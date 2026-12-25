import { NextResponse } from "next/server";
import { generateWithAgent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
import {
  MAX_PRD_REVIEW_CHARS,
  normalizeFixOptions,
  parseReviewJsonObject,
  stripInlineBase64Images,
} from "@/lib/prd-review-helpers";
import type { PrdReviewIssue } from "@/types/workbench";

interface FixOptionsRequestBody {
  title?: string;
  prdMarkdown?: string;
  issue?: Pick<PrdReviewIssue, "id" | "section" | "anchorText" | "issue" | "suggestion">;
}

const GENERATE_OPTIONS_INSTRUCTIONS = [
  "你是一名天财商龙资深产品经理（熟悉餐饮 POS / 餐饮 8、风行供应链、吾享 CRM8 等核心产品线）。请针对下方指定的【门禁问题】，结合当前 PRD 正文所属产品线语境，产出 **3 个有真实业务区分度的处理方案卡片**，供产品经理审阅并三选一。",
  "你只产出方案，不直接改写整篇文档。",
  "",
  "3 个方案的区分要求：",
  "1. 方案 1（recommended=true）：最稳妥、完整闭环、符合餐饮供应链常规实践的推荐方案；",
  "2. 方案 2：轻量/折中或不同业务口径取舍的备选方案（例如实现更轻、或采取另一种规则口径）；",
  "3. 方案 3：更严格管控、保守兜底或分期/降级处理的备选方案。",
  "",
  "PRD 可读性与去技术化铁律（必须遵守）：",
  "- 严禁编造原文未出现的英文变量、数据库字段、接口名或英文状态枚举（如 `order_status`、`ACCEPTED`、`accept_time` 等）。",
  "- 禁止堆砌研发黑话（如“强幂等、快照阈值、枚举闭环、持久化落盘”）；必须用产品、测试、业务一眼能看懂的通俗中文业务语言描述条件、动作和结果。",
  "- 贴合当前 PRD 原文的术语、语气和简洁篇幅，避免冗长。",
  "",
  "每个方案必须包含：",
  '- label：8~22 字简短方案标题；',
  "- rationale：15~45 字说明该方案的业务取舍、优缺点或适用前提；",
  '- mode："replace"（原地替换 targetText）或 "append"（紧接在 targetText 所在行末换行补充）；',
  "- targetText：从下方「当前 PRD 正文」逐字连续复制的真实原文（12~100 字，便于点击后精准落盘）；",
  "- replacement：可直接写入 PRD 正文的正式、规范 Markdown 条款（保留原有缩进或列表层级，不写“建议补充…”空话，不破坏 `{{IMAGE:...}}` 占位符；并在修改内容末尾追加标注 `（适应门禁修改）`，若为表格行则加在最后一个单元格末尾）。",
  "",
  "只返回合法 JSON 对象，禁止添加 Markdown 代码围栏，格式严格如下：",
  '{"fixOptions":[{"label":"方案标题","rationale":"一句话取舍说明","recommended":true,"mode":"replace","targetText":"当前PRD连续原文","replacement":"直接写入PRD的正式Markdown文案"}]}',
].join("\n");

export const maxDuration = 180;

export const POST = withApiLogging("workflow/prd/fix-options", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const body = (await req.json()) as FixOptionsRequestBody;
    const rawPrdMarkdown = typeof body.prdMarkdown === "string" ? body.prdMarkdown : "";
    if (!rawPrdMarkdown.trim()) {
      return NextResponse.json({ error: "当前没有可参考的 PRD 正文" }, { status: 400 });
    }
    const issue = body.issue;
    if (!issue || (!issue.issue?.trim() && !issue.suggestion?.trim())) {
      return NextResponse.json({ error: "缺少待出方案的门禁问题信息" }, { status: 400 });
    }

    const strippedPrd = stripInlineBase64Images(rawPrdMarkdown);
    const title = typeof body.title === "string" ? body.title.trim() : "";

    const issueBlock = [
      "## 待出方案的门禁问题",
      issue.section ? `- 所属章节：${issue.section}` : "",
      issue.anchorText ? `- 定位原文：${issue.anchorText}` : "",
      issue.issue ? `- 问题描述：${issue.issue}` : "",
      issue.suggestion ? `- 门禁建议：${issue.suggestion}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = [
      GENERATE_OPTIONS_INSTRUCTIONS,
      title ? `## 需求标题\n${title}` : "",
      issueBlock,
      `## 当前 PRD 正文\n${strippedPrd.slice(0, MAX_PRD_REVIEW_CHARS)}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const rawOutput = await generateWithAgent(prompt, [], {
      timeoutMs: 180_000,
      useOutputLastMessage: true,
    });

    const parsed = parseReviewJsonObject(rawOutput);
    const fixOptions = normalizeFixOptions(
      parsed.fixOptions,
      issue.id || "opt",
      issue.anchorText
    );
    if (!fixOptions || fixOptions.length === 0) {
      throw new Error("AI 未返回有效的处理方案卡片，请重试");
    }

    return NextResponse.json({ fixOptions });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof SyntaxError
            ? "处理方案解析失败，请重试"
            : err instanceof Error
              ? err.message
              : "生成处理方案失败",
      },
      { status: 500 }
    );
  }
});
