import { NextResponse } from "next/server";
import { generateWithAgent, type AgentProgressEvent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
import { createSseResponse, wantsEventStream } from "@/lib/sse";
import {
  formatPreviousRounds,
  formatReviewSources,
  MAX_PRD_REVIEW_CHARS,
  normalizeChainMetrics,
  normalizeIssues,
  parseReviewJsonObject,
  stripInlineBase64Images,
  type PrdReviewRequestBody,
} from "@/lib/prd-review-helpers";
import type { PrdChainMetrics, PrdReviewRound } from "@/types/workbench";

const MAX_GATE_ISSUES_PER_ROUND = 12;

// 对齐 guardians-requirement-clarification Skill 的需求门禁审查标准（离线只读版）：
// 涵盖 K-15 定级、C1-C10 / K1-K9 / L1-L21(L-S1-L-S4) / T0-T8、F4 图片铁律、G1-G3 全局豁免及多产品 Profile 自动匹配。
const CHAIN_REVIEW_INSTRUCTIONS = [
  "你正在执行「需求门禁（基于 guardians-requirement-clarification 标准）」只读审查。仅依据下方提供的需求资料与当前 PRD 正文严谨审计，不调用工具、不读取外部文件、不直接改写正文、不生成测试用例或 TC 编号。",
  "",
  "## 全局防误报与证据铁律（所有维度前置生效）",
  "- **F4 图片与视觉设计稿不可核验铁律**：正文中的 `[已内嵌图片：...]`、`{{IMAGE:...}}`、`![...](...)`、附件/脑图占位符及外部设计稿链接（Figma/MasterGo 等）均不可核验。①严禁断言“图片中没有规则/未标明 X”；②生成图片/设计稿类问题前必须先查正文是否已有等价文字规则，正文已有则不报错；③仅在正文缺失等价文字时按“规则未文字化”定级（未核验前不得直接判 P0，一般标 medium/P1 并提示 PM 确认图片是否已覆盖）；④带设计稿链接且声明“以设计稿为准”时，主观 UI 可豁免，但业务规则不可豁免。",
  "- **G1 删除线排除**：Markdown 删除线（`~~text~~`）视为显式 Out-of-scope/废弃方案——不对其生成 issue，不计入定级 N/T；但若生效章节仍引用废弃内容，判 P0 矛盾。",
  "- **G2 分期声明豁免**：【一期不支持】【暂不支持】【后续排期】【二期规划】等显式分期声明视为合格 Out-of-scope（C8 通过）；但若正文其他生效处仍描述实现该功能，判 P0 矛盾。",
  "- **提取保真豁免**：钉钉文档提取可能丢失超链接或将分层编号（如 1.f/2.e）扁平化；存在附件/脑图占位符、可定位文档名或按层级可还原的编号时，不得断言“裸引用/编号不存在”。",
  "- **同根因去重与自检**：每条候选问题输出前核对①适用等级与产品线、②是否来自有效正文、③全文/表格/引用中是否已有说明、④同源缺口合并为 1 条，不因多维度重复报错。",
  "",
  "## 执行链路（按 5 步 + 自动匹配产品 Profile 逐项核验）",
  "1. 【资料与 K-15 难易度定级】按业务规则（50分=功能点 N 占 30 + 测试点 T 占 20）与异常场景（35分=空值极值6/并发重复6/数据一致性6/状态流转6/规则冲突6/网络异常2.5/跨系统异常2.5）计算基础分（0~85分）：0-30 为 S 级，31-50 为 M 级，51-68 为 L 级，69-85 为 XL 级（干系人附加分不改等级；资料不足时不凭少量文字硬定 S 级）。",
  "   - 若历史轮次已定级，本次复检直接沿用该 grade，不再重算降级或升级。",
  "2. 【结构完整性 · C1–C10】按适用等级核查：",
  "   - C1–C2 目标用户/角色与业务场景（S 级一句话说明角色、页面和操作即可，不扩写价值/痛点）；",
  "   - C3–C4 适用产品与端类型（产品名已隐含端类型时不重复追问）；",
  "   - C5 定制客户（仅当正文存在明确正向定制词如“定制/专属/仅XX客户/客户特供/私有化/Z5定制/餐饮8隐藏”时核对客户与作用范围；标题含客户名、工单来源、背景提及客户、绑包开通均不算定制证据）；",
  "   - C6 核心功能五要素闭环（前置条件/触发输入/处理规则/输出反馈/后置状态；S 级操作核对触发与反馈、展示核对条件与内容，已写规则仍查一致性）；",
  "   - C7–C8 范围边界（本期做什么；仅 XL 强制 Out-of-scope，且全新功能声明或 G2 分期声明均通过；不列产品/端已隐含排除项）；",
  "   - C9–C10 多端声明与内容核验（仅风行项目适用：检查「是否涉及多端：是/否」，为“是”时核对各端功能或跨端联动；非风行不强制）。给出 completenessRating：A/B/C/D。",
  "3. 【需求清晰度 · K1–K9】核查：",
  "   - K1–K3 模糊词（可能/尽量/大量/频繁/优化/类似等）结合语境判断：背景非实现表述、具体动作或可定位参照、明确不改存量范围、已量化口径均豁免；",
  "   - K4 指代不明（能否从本句/前句确定，不能仅凭相似名认定两对象相同）；",
  "   - K5–K8 正常流及适用的异常/边界/权限（M/L/XL 允许明确“不涉及”或有指向的复用声明，不能用“按常规/同之前”代替；S 级未提后三项时豁免，已写内容仍核对）；",
  "   - K9 仅 S 级涉及公共组件/全局样式/通用文案时查影响范围，不因字眼虚构公共影响。统计 clarityDefects（未豁免缺陷数）。",
  "4. 【逻辑深度与信噪比 · L1–L21 / L-S1–L-S4】核查：",
  "   - L1–L5 同一实体术语、状态流转、字段约束、跨章节同条件规则、基础信息与正文一致性（既有权限点名或设置项名与业务对象名不同不当然算术语冲突；用定义反推示例，矛盾须定位双方）；",
  "   - L6–L9 压缩无约束空话与重复叙述，复杂判断改条件/结果结构；",
  "   - L10–L19（M/L/XL）状态闭环、业务原子性与失败后果、防重、并发、外部依赖失败、非法输入、容量批次、时间频率、数据权限与越权后果（核对只读/无外部依赖等例外，不凭假设制造异常）；",
  "   - L20（L/XL）跨系统一致性与时效（同系统多端同源声明可豁免）；L21（XL）历史数据、业务性能目标、灰度与回退；",
  "   - L-S1–L-S4（S 级）具体入口与影响范围、计算/展示口径、空值极值或全局规范、定义与示例一致。给出 logicConclusion（通过 / 条件通过 / 不通过）。",
  "5. 【可验证性与映射率 · T0–T8】核查：",
  "   - T0 按「触发/前置 + 业务动作 + 可观察结果」拆分规则（连续操作、单字段组合校验、取数后展示不机械拆碎；不同角色/状态/正异常分支分别核对）；",
  "   - T1–T5 主观无量化、引用不可定位、输入输出不明、异常不可构造、前置不可达；",
  "   - T6 S 级适用设计稿/可访问参照/已声明全局规范/统一异常/低成本前置兜底（复用豁免须有具体来源且未变更）；",
  "   - T7 AI/识别功能查准确性与时延量化验收（人工确认后执行可记建议，自动执行不得豁免）；T8 敏感操作授权链查前置与授权数据可构造性。",
  "   - 计算 mappingRate（如 \"92%\"）与 mappingPass：S 级 ≥90% 为 true，M/L/XL 必须 100% 才为 true（规则总数为 0 或未核验时不得假称达标）。",
  "6. 【多产品线领域线索库 · 自动识别】先根据标题、需求背景与正文判断产品线；**仅当有明确产品证据时才启用对应 Profile，且每条命中须经原文场景核验**；产品线不明确时仅执行上述通用标准，不强套特定产品规则：",
  "   - **风行供应链（fengxing）**：启用 C9–C10 多端检查；陷阱库 P-01~P-10（存量成熟规则不重复要求）——硬拦截 P0（high）：P-04 组织概念混淆、P-05 金额/数量精度、P-07 状态枚举冲突、P-09 幂等与并发；条件拦截 P1（medium）：P-01 新增单据单号规则、P-02 跨端同步、P-03 Z5/定制客户、P-06 批量/分页上限、P-08 附件/媒体限制、P-10 时间/时效规则。",
  "   - **餐饮 8（cypos8）**：不启用风行多端检查；陷阱库 C8-01~C8-17——硬拦截 P0（high）：C8-02 营业日/餐段/时间口径、C8-03 点餐模式差异（仅正文出现桌台/直接/混合/点餐模式语境且未声明差异才判 P0，零匹配不适用）、C8-04 支付与会员资产资金风险、C8-05 餐7/多版本升级与数据兼容、C8-06 优惠叠加与分摊、C8-07 待定项/疑问句/空章节（@人区分待决策型 P0 与协作对接型放行；空表先核范围归属，正文已有明确行为定义则放行）、C8-14 敏感操作权限与双人授权；条件拦截 P1（medium）：C8-01 前后台配置联动生效时机、C8-08 多产品线兼容、C8-10 跨需求引用完整性（遵循提取保真豁免）、C8-11 跨团队依赖职责边界、C8-12 存量设置项升级映射、C8-13 硬件外设兼容、C8-15 离线/弱网/断电、C8-16 税务/票据口径、C8-17 跨文档重复一致性。",
  "   - **吾享-CRM8（crm8）**：不启用风行多端检查；启用 **G3 指代归一硬豁免**（正文中单独出现的「CRM/CRM系统/crm后台/会员系统」恒等价于 CRM8，禁止判产品归属歧义或元信息矛盾）；若涉及存量会员/卡券等模块改动且未声明“不涉及 CRM7”，最多合并输出 1 条 P1 提示确认 CRM7 回归范围与关键测试覆盖。",
  "",
  "## 复检（门禁核验）铁律",
  "- 若下方存在「历史问题」：首轮发现的问题是否修复必须在现稿中按实质含义核验；已真正修复的不再列出。",
  "- 复检门禁核心看基线 P0 是否全部修复、以及修改是否引入新的 P0 回归；新发现的非阻塞改进仅可标为 medium（P1），不得因角度波动强行升级为 P0 阻塞。",
  "- 正文中用于追踪门禁变更的「（适应门禁修改）」标注属于正常留痕标记，复检时直接忽略，不得将其判为冗余、格式瑕疵或清晰度缺陷。",
  "",
  "## 3 个可选处理方案卡片（fixOptions，核心要求）",
  "- 每条 issue 必须固定输出 3 个有区分度的处理方案卡片（fixOptions 数组严格 3 项），让产品经理先看清具体改写内容，再自己选一个方案修改 PRD：",
  "  - 方案 1（recommended=true）：最稳妥、贴合当前业务常规实践的推荐完整方案；",
  "  - 方案 2：轻量/折中或不同业务取舍的备选方案（例如改动面更小、或按不同口径/复用既有规范处理）；",
  "  - 方案 3：更严格管控、保守兜底或显式范围裁剪/分期处理的备选方案。",
  "- 防越权约束：若某项缺口依赖尚未确认的业务决策（如具体数值、阈值、客户范围），方案文案应给出结构化可落稿条款并用 `[待确认：...]` 标出需业务拍板的具体值，同时在 rationale 中说明业务前提，不把推测伪装成已确认事实。",
  "- **PRD 可读性与去技术化铁律（必须遵守）**：",
  "  - 严禁编造原文未出现的英文变量、数据库字段、接口名或英文状态枚举（如 `order_status`、`ACCEPTED`、`accept_time`、`prepare_start_time` 等）。",
  "  - 禁止堆砌研发黑话（如“强幂等、快照阈值、枚举闭环、持久化落盘、内存态”）；必须用产品、测试、业务一眼能看懂的通俗中文业务语言描述条件、动作和结果（例如写“同一笔外卖单只提醒一次”而非“做门店级强幂等去重”）。",
  "  - 贴合当前 PRD 原文的术语、语气和简洁篇幅，点到即止，不把简单规则写成冗长的技术规格书。",
  "- 每个方案字段：",
  '  - label：8~22 字通俗中文方案标题（如"同一外卖单只提醒一次，按营业日记录"）；',
  "  - rationale：15~45 字说明该方案的业务影响、优缺点或适用前提；",
  '  - mode："replace"（替换 targetText 所在片段）或 "append"（紧接在 targetText 所在行末换行补充）；',
  "  - targetText：从当前 PRD 正文逐字连续截取的原文片段（用于前端零等待精准定位替换，缺省回退 anchorText）；",
  "  - replacement：可直接落入 PRD 正文的完整、规范 Markdown 条款（保留原有列表缩进/标题/表格格式；直接写正式 PRD 文案，禁止写“建议补充…”这类空话，禁止破坏 `{{IMAGE:...}}` 占位符；并在修改内容末尾追加标注 `（适应门禁修改）`，若为表格行则加在最后一个单元格末尾）。",
  "",
  "## 防幻觉与定位要求",
  "- 所有引用原文必须真实存在于当前 PRD 正文中；找不到支撑的猜测问题必须删除。",
  "- 最多输出 12 条最有价值的问题，按 P0(high) -> P1(medium) -> 细节(low) 排序。",
  "- anchorText 必须从当前 PRD 正文逐字连续截取 8~35 字（用于前端自动高亮定位）；若整节缺失，取相邻章节标题或上下文原句。",
  "- 只返回合法 JSON 对象，禁止添加 Markdown 代码围栏，格式严格如下：",
  '{"summary":"40~90字门禁总评，点明识别产品线(如有)、定级、关键阻塞项与放行建议","chainMetrics":{"grade":"M","baseScore":42,"completenessRating":"B","clarityDefects":2,"logicConclusion":"条件通过","mappingRate":"88%","mappingPass":false,"pitfallHits":["P-05 金额/数量精度"]},"issues":[{"severity":"high","dimension":"逻辑深度","section":"3.2 结算规则","anchorText":"当前PRD中的连续原文8到35字","issue":"明确问题描述与业务影响","suggestion":"可直接落地的量化改写建议","fixOptions":[{"label":"简短方案标题","rationale":"一句话业务取舍说明","recommended":true,"mode":"replace","targetText":"当前PRD连续原文","replacement":"可直接写入PRD的正式Markdown改写文案"}]}]}',
].join("\n");

export const maxDuration = 300;

export const POST = withApiLogging("workflow/prd/gate-review", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const body = (await req.json()) as PrdReviewRequestBody;
    const rawPrdMarkdown = typeof body.prdMarkdown === "string" ? body.prdMarkdown.trim() : "";
    if (!rawPrdMarkdown) {
      return NextResponse.json({ error: "当前没有可审查的 PRD 内容" }, { status: 400 });
    }
    const prdMarkdown = stripInlineBase64Images(rawPrdMarkdown);

    const previousRounds = Array.isArray(body.previousRounds) ? body.previousRounds : [];
    const nextRound = previousRounds.length + 1;
    const previousGrade: PrdChainMetrics["grade"] | undefined =
      previousRounds.find((r) => r.chainMetrics?.grade)?.chainMetrics?.grade;

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const prdScope =
      prdMarkdown.length > MAX_PRD_REVIEW_CHARS ? `，仅前 ${MAX_PRD_REVIEW_CHARS} 字` : "";

    const roundModeNote =
      previousRounds.length > 0
        ? `本次为第 ${nextRound} 轮「门禁核验」：请沿用既有需求等级「${previousGrade || "M"}」，逐条核验历史 P0/P1 是否在现稿中修复，并检查有无新引入的 P0 回归。`
        : `本次为第 1 轮「首次门禁审查」：请完成 K-15 定级、C/K/L/T 全维度核验及自动匹配产品线领域线索库检查。`;

    const prompt = [
      CHAIN_REVIEW_INSTRUCTIONS,
      roundModeNote,
      title ? `## 需求标题\n${title}` : "",
      ...formatReviewSources(body),
      formatPreviousRounds(previousRounds),
      `## 当前 PRD 正文（第 ${nextRound} 轮门禁审查版本${prdScope}）\n${prdMarkdown.slice(0, MAX_PRD_REVIEW_CHARS)}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const execute = async (
      onProgress?: (event: AgentProgressEvent) => void,
      signal?: AbortSignal
    ) => {
      const rawOutput = await generateWithAgent(prompt, [], {
        timeoutMs: 300_000,
        useOutputLastMessage: true,
        onProgress,
        signal: signal ?? req.signal,
      });

      const parsedObj = parseReviewJsonObject(rawOutput);
      const parsedSummary =
        typeof parsedObj.summary === "string" ? parsedObj.summary.trim() : "";
      const issues = normalizeIssues(parsedObj.issues ?? [], nextRound, {
        maxIssues: MAX_GATE_ISSUES_PER_ROUND,
        idPrefix: "g",
      });
      if (!issues) {
        throw new Error("AI 代理返回的门禁审查结果格式有误，请重试");
      }

      const chainMetrics = normalizeChainMetrics(
        parsedObj.chainMetrics,
        issues,
        previousGrade
      );

      // 首检：P0 = 0 且测试映射率达标才过门禁；复检：仅依 P0 判定（/prd-chain-review 规范 Step 8.3）
      const isReReview = nextRound > 1;
      const mappingBlocking = !isReReview && chainMetrics.mappingPass === false;
      const passed = chainMetrics.p0Count === 0 && !mappingBlocking;

      const summary =
        parsedSummary ||
        (passed
          ? `需求定级 ${chainMetrics.grade} 级，已通过需求门禁核验（0 个 P0 阻塞项${chainMetrics.mappingRate ? `，测试映射率 ${chainMetrics.mappingRate}` : ""}）。`
          : `需求定级 ${chainMetrics.grade} 级，未通过门禁：发现 ${chainMetrics.p0Count} 个 P0 阻塞项${chainMetrics.p1Count ? `、${chainMetrics.p1Count} 个 P1 建议项` : ""}${mappingBlocking ? `，测试映射率 ${chainMetrics.mappingRate} 未达标` : ""}。`);

      const reviewRound: PrdReviewRound = {
        round: nextRound,
        summary,
        passed,
        issues,
        time: new Date().toLocaleTimeString("zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        chainMetrics,
      };

      return { reviewRound };
    };

    if (wantsEventStream(req)) {
      return createSseResponse(
        (emit, signal) => execute(emit, signal),
        `正在执行第 ${nextRound} 轮需求门禁审查`,
        req.signal
      );
    }

    return NextResponse.json(await execute(undefined, req.signal));
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof SyntaxError
            ? "门禁审查结果解析失败，请重试"
            : err instanceof Error
              ? err.message
              : "执行需求门禁审查失败",
      },
      { status: 500 }
    );
  }
});
