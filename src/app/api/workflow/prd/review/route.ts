import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { generateWithAgent, type AgentProgressEvent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
import { createSseResponse, wantsEventStream } from "@/lib/sse";
import {
  formatPreviousRounds,
  formatReviewSources,
  MAX_PRD_REVIEW_CHARS,
  normalizeIssues,
  parseReviewJsonObject,
  stripInlineBase64Images,
  type PrdReviewRequestBody,
} from "@/lib/prd-review-helpers";
import type { PrdReviewRound } from "@/types/workbench";

const MAX_ISSUES_PER_ROUND = 8;

// 配合 .agents/skills/zh-prd-writing-standard/references/review-checklist.md 执行工作台只读审查。
const REVIEW_INSTRUCTIONS = [
  "按《中文需求文档编写规范》及下方审查清单只读审查当前 PRD。仅依据下方资料，不调用工具、不读取文件、不改稿。",
  "第一遍（读者与渲染视角）：从标题及段首识别本期改动，沿典型场景核对前提、处理、结果和例外；同步检查四层去重（标题、正文、图注、截图画面间删去不损失判断依据的复述）。",
  "第二遍（来源对照视角）：以有效确认和正式需求为依据，区分本期变更、沿用规则与待确认事项。复核关联规则、示例、测试、图表及引用。按实质含义核验历史问题，即使用户已标处理也以现稿为准。已修复项不再提，未闭环、修改引发的新矛盾、已删内容换名重现及新发现的缺口继续指出。",
  "按适用范围核对八项：",
  "1. 业务准确完整：本期范围、必要条件、处理时点、结果及例外与来源一致；不把研发内部实现推演为页面需求，不把客户自定义名当标准枚举。",
  "2. 文案易懂：标题说明对象和动作，段首给结论，术语首次就地解释；控件状态直写「显示/不显示」「可点击/置灰」（不用「放开/放宽/取值」）；不搬研发视角表头与实现步骤；避免单句或单元格堆叠分号、多个「或」和斜杠。",
  "3. 章节归属与重复：遵循适用模板，完整主稿按修订与目录 → 用户故事 → 需求概述（含版本要求） → 需求影响范围 → 业务流程与详细方案 → 测试要点组织。同一规则只在一处完整说明，短前提可就近保留。",
  "4. 正文过程说明：内部讨论、工具输出和核查记录归正文外，保留实际待确认事项。",
  "5. 测试粒度：覆盖新增及受影响的既有行为、关键例外和预期结果，涉及共用接口时覆盖非目标模式/老端回归。",
  "6. 示例与数据：示例紧跟规则、按小节连续编号，核对条件、数值和结果。",
  "7. 标题编号、目录与引用：层级、顺序及交叉引用对应实际正文。",
  "8. 图表与附件：与对应规则、操作或步骤相邻；报表给出参考表头和具体值并核对统计口径；HTML 表格标签顶格写不缩进。`{{IMAGE:...}}` 是合法插图占位符。",
  "资料标明截断时，在总评注明范围，不把未提供的部分当成缺项。按严重程度输出最多 8 条问题：high 为关键缺失、冲突或高影响待确认项，medium 为边界、联动、示例或测试不足，low 为文字、排版和编号细节。",
  "每条说明位置、依据和业务影响，给可直接替换或补充的表述。业务结果未确定时，写明待确认的决策点。anchorText 从当前 PRD 逐字连续截取 8～35 字，缺整段时用附近标题或原文。",
  '只返回合法 JSON 对象，不加代码围栏。格式为 {"summary":"20～60 字总评，含复核结论","issues":[{"severity":"high","section":"章节名","anchorText":"当前 PRD 原文","issue":"问题、依据与影响","suggestion":"修改建议或待确认点"}]}。无实质问题时 issues 为 []。',
].join("\n");

export const maxDuration = 300;

export const POST = withApiLogging("workflow/prd/review", async (req: Request) => {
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

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const prdScope =
      prdMarkdown.length > MAX_PRD_REVIEW_CHARS ? `，仅前 ${MAX_PRD_REVIEW_CHARS} 字` : "";

    const reviewChecklistPath = join(
      process.cwd(),
      ".agents",
      "skills",
      "zh-prd-writing-standard",
      "references",
      "review-checklist.md"
    );
    const reviewChecklist = (await readFile(reviewChecklistPath, "utf-8").catch(() => "")).trim();

    const prompt = [
      REVIEW_INSTRUCTIONS,
      reviewChecklist ? `## 审查清单（来自 Skill）\n${reviewChecklist}` : "",
      title ? `## 需求标题\n${title}` : "",
      ...formatReviewSources(body),
      formatPreviousRounds(previousRounds),
      `## 当前 PRD 正文（第 ${nextRound} 轮待审查版本${prdScope}）\n${prdMarkdown.slice(0, MAX_PRD_REVIEW_CHARS)}`,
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
        maxIssues: MAX_ISSUES_PER_ROUND,
        idPrefix: "r",
      });
      if (!issues) {
        throw new Error("AI 代理返回的审查结果格式有误，请重试");
      }

      const passed = issues.length === 0;
      const summary =
        parsedSummary ||
        (passed
          ? "已通过 AI 审查，文档结构、业务规则与测试要点均较完整。"
          : `共发现 ${issues.length} 处可优化点，建议按优先级逐条定位修改。`);

      const reviewRound: PrdReviewRound = {
        round: nextRound,
        summary,
        passed,
        issues,
        time: new Date().toLocaleTimeString("zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };

      return { reviewRound };
    };

    if (wantsEventStream(req)) {
      return createSseResponse(
        (emit, signal) => execute(emit, signal),
        `正在执行第 ${nextRound} 轮 AI 规范审查`,
        req.signal
      );
    }

    return NextResponse.json(await execute(undefined, req.signal));
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof SyntaxError
            ? "审查结果解析失败，请重试"
            : err instanceof Error
              ? err.message
              : "执行规范审查失败",
      },
      { status: 500 }
    );
  }
});
