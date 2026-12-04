import { NextResponse } from "next/server";
import { generateWithAgent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
import {
  formatPreviousRounds,
  formatReviewSources,
  MAX_PRD_REVIEW_CHARS,
  normalizeChainMetrics,
  normalizeIssues,
  parseReviewJsonObject,
  type PrdReviewRequestBody,
} from "@/lib/prd-review-helpers";
import type { PrdChainMetrics, PrdReviewRound } from "@/types/workbench";

const MAX_GATE_ISSUES_PER_ROUND = 12;

// 融合 /prd-chain-review 编排与 K-15 定级、完整性、清晰度、逻辑、可测试性及领域陷阱库（P-01~P-10）的离线门禁指令。
const CHAIN_REVIEW_INSTRUCTIONS = [
  "你正在执行「需求门禁（PRD Chain Review）」只读链式审查。仅依据下方提供的需求资料与当前 PRD 正文进行严谨审计，不调用工具、不读取外部文件、不改写正文。",
  "",
  "## 执行链路（严格按 5 步 + 领域陷阱库顺序核验）",
  "1. 【难易度定级 · K-15 方案】按业务规则维度（50分=功能点数N占30+测试点T占20）与异常场景维度（35分=空值极值6/并发重复6/数据一致性6/状态流转6/规则冲突6/网络异常2.5/跨系统异常2.5）计算基础分（0~85分）：0-30 为 S 级（轻量/展示类），31-50 为 M 级，51-68 为 L 级，69-85 为 XL 级。",
  "   - 若历史轮次已定级，本次复检直接沿用该 grade，不再重算降级或升级。",
  "2. 【完整性审查 · 等级感知】核查：目标用户与场景、适用产品/端类型（PC/APP/小程序等，Z5需标定制客户）、功能五要素闭环（前置/触发/处理/输出/后置；S级豁免复杂处理与后置状态）、范围边界（In-scope/Out-of-scope；S级豁免Out-of-scope，且禁止将已明确仅做某端的天然排除项作为Out-of-scope建议）。给出整体评级 completenessRating：A/B/C/D。",
  "3. 【清晰度合规审查】扫描未获语境豁免的模糊词（轻度：可能/大概/基本/尽量/显著提升；中度：大量/较多/少量/频繁/高性能；重度：优化/改善/更友好/参考/类似——背景说明、指向具体模块/设计稿或范围不修改声明可豁免）、代词指代不明（它/该/这些/那些/此）及四大结构（正常流/异常流/边界条件/权限控制，S级豁免后三项）。统计 clarityDefects（未豁免缺陷数）。",
  "4. 【逻辑深度与信噪比审查】核查：名词/概念前后漂移、状态流转矛盾、字段必填与示例冲突、跨章节同条件规则互斥、文档头声明与正文归属矛盾；剔除无阈值空话（必须补量化指标）；M/L/XL级检查状态闭环/防重/并发/容错/容量上限/数据隔离，L/XL附加跨系统一致性或迁移灰度（同端同源声明可豁免）。给出 logicConclusion（通过 / 条件通过 / 不通过）。",
  "5. 【可测试性审查与映射率门禁】将业务规则按「触发条件+执行动作+预期结果」原子化拆解，识别5类不可测项（主观无量化、隐藏/同上偷懒逻辑、输入输出不明确、异常无法构造、前置数据无造数路径；S级适用设计稿/参照物/全局规范/低成本造数兜底）。计算规则测试映射率 mappingRate（如 \"92%\"），并判定 mappingPass：S级 ≥90% 为 true，M/L/XL 必须 100% 才为 true。",
  "6. 【领域陷阱种子库（P-01~P-10）逐项核对】先判是否适用（存量成熟规则不重复要求、标不适用不拦截）：",
  "   - P-04 组织/主体概念混淆、P-05 金额/数量精度单位舍入、P-07 状态枚举冲突、P-09 幂等/防重复提交与并发拦截 → 若适用且缺失/违反，一律定为 P0（severity=\"high\"，硬拦截）。",
  "   - P-01 新增单据单号规则、P-02 跨端同步、P-03 Z5/定制客户标注、P-06 批量/导入导出分页上限、P-08 上传附件格式大小数量、P-10 周期/对账时间边界 → 若适用且缺失，定为 P1（severity=\"medium\"，条件拦截）。",
  "",
  "## 复检（门禁核验）铁律",
  "- 若下方存在「历史问题」：首轮发现的问题是否修复必须在现稿中按实质含义核验；已真正修复的不再列出。",
  "- 复检门禁核心看基线 P0 是否全部修复、以及修改是否引入新的 P0 回归；新发现的非阻塞改进仅可标为 medium（P1），不得因角度波动强行升级为 P0 阻塞。",
  "",
  "## 防幻觉与定位要求",
  "- 所有引用原文必须真实存在于当前 PRD 正文中；找不到支撑的猜测问题必须删除。",
  "- 最多输出 12 条最有价值的问题，按 P0(high) -> P1(medium) -> 细节(low) 排序。",
  "- anchorText 必须从当前 PRD 正文逐字连续截取 8~35 字（用于前端自动高亮定位）；若整节缺失，取相邻章节标题或上下文原句。",
  "- 只返回合法 JSON 对象，禁止添加 Markdown 代码围栏，格式严格如下：",
  '{"summary":"40~90字门禁总评，点明定级、关键阻塞项与放行建议","chainMetrics":{"grade":"M","baseScore":42,"completenessRating":"B","clarityDefects":2,"logicConclusion":"条件通过","mappingRate":"88%","mappingPass":false,"pitfallHits":["P-05 金额/数量精度"]},"issues":[{"severity":"high","dimension":"逻辑深度","section":"3.2 结算规则","anchorText":"当前PRD中的连续原文8到35字","issue":"明确问题描述与业务影响","suggestion":"可直接落地的量化改写建议"}]}',
].join("\n");

export const maxDuration = 300;

export const POST = withApiLogging("workflow/prd/gate-review", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const body = (await req.json()) as PrdReviewRequestBody;
    const prdMarkdown = typeof body.prdMarkdown === "string" ? body.prdMarkdown.trim() : "";
    if (!prdMarkdown) {
      return NextResponse.json({ error: "当前没有可审查的 PRD 内容" }, { status: 400 });
    }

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
        : `本次为第 1 轮「首次门禁审查」：请完成 K-15 定级与全链路 5 维度 + 领域陷阱库（P-01~P-10）核验。`;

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

    const rawOutput = await generateWithAgent(prompt, [], {
      timeoutMs: 300_000,
      useOutputLastMessage: true,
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

    return NextResponse.json({ reviewRound });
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
