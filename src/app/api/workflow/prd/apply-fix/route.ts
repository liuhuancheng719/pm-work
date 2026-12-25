import { NextResponse } from "next/server";
import { generateWithAgent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
import {
  annotateGateFixReplacement,
  applyPrdFixLocally,
  MAX_PRD_REVIEW_CHARS,
  parseReviewJsonObject,
  stripInlineBase64Images,
} from "@/lib/prd-review-helpers";
import type { PrdFixMode, PrdFixOption, PrdReviewIssue } from "@/types/workbench";

interface ApplyFixRequestBody {
  title?: string;
  prdMarkdown?: string;
  issue?: Pick<PrdReviewIssue, "id" | "section" | "anchorText" | "issue" | "suggestion">;
  option?: Pick<PrdFixOption, "id" | "label" | "rationale" | "mode" | "targetText" | "replacement">;
  customInstruction?: string;
}

const APPLY_FIX_INSTRUCTIONS = [
  "你是一名天财商龙资深产品经理（熟悉餐饮 POS / 餐饮 8、风行供应链、吾享 CRM8 等核心产品线），正在对 PRD 正文执行【单点精准修复】。",
  "只针对给定的门禁问题与推荐方案，给出最小范围的局部 Markdown 补丁，绝对不要重写整篇文档，不要修改其他无关章节，不要删改 `{{IMAGE:...}}` 图片占位符。",
  "",
  "输出要求：",
  "1. 必须从下方「当前 PRD 正文」中逐字连续复制一段真实存在的原文作为 targetText（建议 12~120 字，足以唯一定位修改位置）。",
  '2. mode 只能是 "replace"（将 targetText 原地替换为 replacement）或 "append"（紧接在 targetText 所在行末换行追加 replacement）。',
  "3. replacement 必须是可直接落入 PRD 正文的正式、规范 Markdown 条款（保留原有缩进、编号或列表层级），禁止写“建议补充…”等元话术；严禁编造原文不存在的英文字段/状态枚举（如 `order_status`/`ACCEPTED`）或堆砌研发黑话，必须用通俗清晰的中文业务语言，贴合原 PRD 风格；并在修改内容末尾追加标注 `（适应门禁修改）`（若为表格行则加在最后一个单元格末尾）。",
  "4. 只返回合法 JSON 对象，禁止添加 Markdown 代码围栏，格式严格如下：",
  '{"label":"8~24字修复摘要","mode":"replace","targetText":"从当前PRD逐字复制的原文","replacement":"直接写入PRD的正式Markdown文案"}',
].join("\n");

export const maxDuration = 180;

export const POST = withApiLogging("workflow/prd/apply-fix", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  try {
    const body = (await req.json()) as ApplyFixRequestBody;
    const rawPrdMarkdown = typeof body.prdMarkdown === "string" ? body.prdMarkdown : "";
    if (!rawPrdMarkdown.trim()) {
      return NextResponse.json({ error: "当前没有可修改的 PRD 正文" }, { status: 400 });
    }
    const issue = body.issue;
    if (!issue || (!issue.issue?.trim() && !issue.suggestion?.trim())) {
      return NextResponse.json({ error: "缺少待修复的问题信息" }, { status: 400 });
    }

    const strippedPrd = stripInlineBase64Images(rawPrdMarkdown);
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const option = body.option;
    const customInstruction =
      typeof body.customInstruction === "string" ? body.customInstruction.trim() : "";

    const issueBlock = [
      "## 待修复的门禁问题",
      issue.section ? `- 所属章节：${issue.section}` : "",
      issue.anchorText ? `- 原定位片段：${issue.anchorText}` : "",
      issue.issue ? `- 问题描述：${issue.issue}` : "",
      issue.suggestion ? `- 修改建议：${issue.suggestion}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const optionBlock = customInstruction
      ? [
          "## 用户自定义修改要求（最高优先级，请严格按此口径落地到当前正文）",
          customInstruction,
        ].join("\n")
      : option
        ? [
            "## 用户已选定的修改方案（请严格按此方案落地到当前正文）",
            option.label ? `- 方案名称：${option.label}` : "",
            option.rationale ? `- 业务说明：${option.rationale}` : "",
            option.replacement ? `- 期望落地的核心文案：\n${option.replacement}` : "",
          ]
            .filter(Boolean)
            .join("\n")
        : "## 修改策略\n请直接给出最稳妥、可落地的推荐修复条款并生成精准局部补丁。";

    const prompt = [
      APPLY_FIX_INSTRUCTIONS,
      title ? `## 需求标题\n${title}` : "",
      issueBlock,
      optionBlock,
      `## 当前 PRD 正文\n${strippedPrd.slice(0, MAX_PRD_REVIEW_CHARS)}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const rawOutput = await generateWithAgent(prompt, [], {
      timeoutMs: 180_000,
      useOutputLastMessage: true,
    });

    const parsed = parseReviewJsonObject(rawOutput);
    const targetText =
      typeof parsed.targetText === "string" ? parsed.targetText.trim() : "";
    const rawReplacement =
      typeof parsed.replacement === "string" ? parsed.replacement.trim() : "";
    const replacement = rawReplacement ? annotateGateFixReplacement(rawReplacement) : "";
    const mode: PrdFixMode =
      typeof parsed.mode === "string" && parsed.mode.trim().toLowerCase() === "append"
        ? "append"
        : "replace";
    const label =
      typeof parsed.label === "string" && parsed.label.trim()
        ? parsed.label.trim()
        : customInstruction
          ? `自定义：${customInstruction.slice(0, 18)}${customInstruction.length > 18 ? "…" : ""}`
          : option?.label || "AI 推荐修复";

    if (!replacement) {
      throw new Error("AI 未返回有效的修改文案，请重试或点击「定位修改」手动调整");
    }

    const patchResult = applyPrdFixLocally(
      rawPrdMarkdown,
      { anchorText: issue.anchorText || "" },
      { mode, targetText: targetText || issue.anchorText, replacement }
    );

    if (!patchResult.ok) {
      return NextResponse.json(
        {
          error: "未能在当前正文中精确匹配修改位置（原文可能已变动），请点击「定位修改」手动粘贴以下方案。",
          fallbackOption: {
            id: option?.id || `${issue.id || "fix"}-ai`,
            label,
            mode,
            targetText,
            replacement,
          },
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      nextMarkdown: patchResult.nextMarkdown,
      appliedOption: {
        id: option?.id || `${issue.id || "fix"}-ai`,
        label,
        mode,
        targetText: patchResult.matchedText || targetText,
        replacement,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof SyntaxError
            ? "AI 修复补丁解析失败，请重试"
            : err instanceof Error
              ? err.message
              : "执行 AI 一键修复失败",
      },
      { status: 500 }
    );
  }
});
