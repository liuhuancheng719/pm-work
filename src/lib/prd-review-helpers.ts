import type {
  PrdChainMetrics,
  PrdFixMode,
  PrdFixOption,
  PrdReviewIssue,
  PrdReviewRound,
  PrdReviewSeverity,
} from "@/types/workbench";

export const MAX_PRD_REVIEW_CHARS = 60_000;

/**
 * Strips raw base64 image payloads before sending PRD text to LLM review so
 * embedded screenshots never blow up the 60k-char review window.
 */
export function stripInlineBase64Images(markdown: string): string {
  const withoutMdDataUrl = markdown.replace(
    /!\[([^\]]*)\]\(\s*<?data:image\/[a-z0-9.+-]+;base64,[^)\s>]+>?(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/gi,
    (_, alt: string) => `[已内嵌图片：${(alt || "配图").trim()}]`
  );
  return withoutMdDataUrl.replace(
    /<img\b[^>]*\bsrc\s*=\s*(?:"data:image\/[^"]*"|'data:image\/[^']*'|data:image\/[^\s>]+)[^>]*>/gi,
    (tag: string) => {
      const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const label = (altMatch?.[1] ?? altMatch?.[2] ?? altMatch?.[3] ?? "配图").trim();
      return `[已内嵌图片：${label || "配图"}]`;
    }
  );
}

export interface PrdReviewRequestBody {
  title?: string;
  requirement?: string;
  clarification?: string;
  supplementedRequirement?: string;
  prdMarkdown?: string;
  previousRounds?: PrdReviewRound[];
}

export function normalizeSeverity(value: unknown): PrdReviewSeverity {
  if (typeof value !== "string") return "medium";
  const lower = value.trim().toLowerCase();
  if (
    lower === "high" ||
    lower === "p0" ||
    lower === "必改" ||
    lower === "高" ||
    lower === "阻塞"
  ) {
    return "high";
  }
  if (lower === "low" || lower === "p2" || lower === "细节" || lower === "低") {
    return "low";
  }
  return "medium";
}

function normalizeFixMode(value: unknown): PrdFixMode {
  if (typeof value === "string" && value.trim().toLowerCase() === "append") {
    return "append";
  }
  return "replace";
}

export const GATE_FIX_ANNOTATION = "（适应门禁修改）";

/**
 * Ensures gate-review modified content ends with 「（适应门禁修改）」 without
 * duplicating the tag or breaking Markdown table rows.
 */
export function annotateGateFixReplacement(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return trimmed;
  if (trimmed.includes(GATE_FIX_ANNOTATION)) return trimmed;

  const lines = trimmed.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const lineTrimmed = line.trim();
    if (!lineTrimmed || /^```/.test(lineTrimmed) || /^\|?[\s:-]+\|[\s|:-]*$/.test(lineTrimmed)) {
      continue;
    }
    // Keep Markdown table syntax intact by placing the tag inside the last cell
    if (lineTrimmed.startsWith("|") && lineTrimmed.endsWith("|")) {
      const lastPipeIdx = line.lastIndexOf("|");
      const beforePipe = line.slice(0, lastPipeIdx).replace(/\s+$/, "");
      lines[i] = `${beforePipe}${GATE_FIX_ANNOTATION} |`;
    } else {
      lines[i] = `${line.replace(/\s+$/, "")}${GATE_FIX_ANNOTATION}`;
    }
    return lines.join("\n");
  }
  return `${trimmed}${GATE_FIX_ANNOTATION}`;
}

export function normalizeFixOptions(
  raw: unknown,
  issueId: string,
  fallbackAnchor?: string
): PrdFixOption[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const options: PrdFixOption[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const rawReplacement =
      typeof rec.replacement === "string" ? rec.replacement.trim() : "";
    if (!rawReplacement) continue;
    const replacement = annotateGateFixReplacement(rawReplacement);
    const label =
      typeof rec.label === "string" && rec.label.trim()
        ? rec.label.trim()
        : `方案 ${options.length + 1}`;
    const rationale =
      typeof rec.rationale === "string" && rec.rationale.trim()
        ? rec.rationale.trim()
        : undefined;
    const targetText =
      typeof rec.targetText === "string" && rec.targetText.trim()
        ? rec.targetText.trim()
        : fallbackAnchor?.trim() || undefined;
    const mode = normalizeFixMode(rec.mode);
    const recommended = rec.recommended === true;
    options.push({
      id:
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim()
          : `${issueId}-opt${options.length + 1}`,
      label,
      ...(rationale ? { rationale } : {}),
      ...(recommended ? { recommended: true } : {}),
      mode,
      ...(targetText ? { targetText } : {}),
      replacement,
    });
    if (options.length >= 3) break;
  }
  if (options.length === 0) return undefined;
  if (!options.some((opt) => opt.recommended)) {
    options[0].recommended = true;
  }
  return options;
}

export interface LocalPatchResult {
  ok: boolean;
  nextMarkdown: string;
  matchedText?: string;
}

function stripLightMarkdown(text: string): string {
  return text
    .replace(/[`*_~]/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/, "")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function findTargetRange(
  markdown: string,
  candidates: string[]
): { start: number; end: number; matched: string } | null {
  for (const rawCandidate of candidates) {
    const candidate = rawCandidate.trim();
    if (!candidate) continue;
    const exactIdx = markdown.indexOf(candidate);
    if (exactIdx !== -1) {
      return {
        start: exactIdx,
        end: exactIdx + candidate.length,
        matched: candidate,
      };
    }
  }

  // Fallback: line-level normalized match so minor bold/quote/spacing diffs still work
  const lines = markdown.split("\n");
  for (const rawCandidate of candidates) {
    const normCandidate = stripLightMarkdown(rawCandidate);
    if (normCandidate.length < 6) continue;
    let offset = 0;
    for (const line of lines) {
      const normLine = stripLightMarkdown(line);
      if (normLine && normLine.includes(normCandidate)) {
        return {
          start: offset,
          end: offset + line.length,
          matched: line,
        };
      }
      offset += line.length + 1;
    }
  }
  return null;
}

export function applyPrdFixLocally(
  markdown: string,
  issue: Pick<PrdReviewIssue, "anchorText">,
  option: Pick<PrdFixOption, "mode" | "targetText" | "replacement">
): LocalPatchResult {
  const replacement = annotateGateFixReplacement(option.replacement);
  if (!replacement) {
    return { ok: false, nextMarkdown: markdown };
  }

  const candidates = [option.targetText ?? "", issue.anchorText ?? ""].filter(
    (s) => s.trim().length > 0
  );
  const found = findTargetRange(markdown, candidates);
  if (!found) {
    return { ok: false, nextMarkdown: markdown };
  }

  if (option.mode === "append") {
    const lineEndIdx = markdown.indexOf("\n", found.end);
    const insertAt = lineEndIdx === -1 ? markdown.length : lineEndIdx;
    const prefix = "\n";
    const nextMarkdown =
      markdown.slice(0, insertAt) + prefix + replacement + markdown.slice(insertAt);
    return { ok: true, nextMarkdown, matchedText: found.matched };
  }

  const nextMarkdown =
    markdown.slice(0, found.start) + replacement + markdown.slice(found.end);
  return { ok: true, nextMarkdown, matchedText: found.matched };
}

export function normalizeIssues(
  raw: unknown,
  roundNumber: number,
  options?: { maxIssues?: number; idPrefix?: string; defaultSection?: string }
): PrdReviewIssue[] | null {
  if (!Array.isArray(raw)) return null;
  const maxIssues = options?.maxIssues ?? 8;
  const idPrefix = options?.idPrefix ?? "r";
  const defaultSection = options?.defaultSection ?? "文档正文";

  const items: PrdReviewIssue[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const issue = typeof rec.issue === "string" ? rec.issue.trim() : "";
    const suggestion = typeof rec.suggestion === "string" ? rec.suggestion.trim() : "";
    if (!issue && !suggestion) continue;
    const rawSection = typeof rec.section === "string" ? rec.section.trim() : "";
    const dimension = typeof rec.dimension === "string" ? rec.dimension.trim() : "";
    const section =
      dimension && rawSection && !rawSection.includes(dimension)
        ? `${dimension} · ${rawSection}`
        : rawSection || dimension || defaultSection;
    const anchorText = typeof rec.anchorText === "string" ? rec.anchorText.trim() : "";
    const issueId = `${idPrefix}${roundNumber}-${items.length + 1}`;
    const fixOptions = normalizeFixOptions(rec.fixOptions, issueId, anchorText);
    items.push({
      id: issueId,
      severity: normalizeSeverity(rec.severity),
      section,
      anchorText,
      issue: issue || "此处表述需补充完善",
      suggestion: suggestion || "请按规范补充完整口径与示例。",
      resolved: false,
      ...(fixOptions ? { fixOptions } : {}),
    });
    if (items.length >= maxIssues) break;
  }
  return items;
}

export function formatPreviousRounds(rounds: PrdReviewRound[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const round of rounds.slice(-4).reverse()) {
    for (const item of round.issues) {
      const key = JSON.stringify([item.section, item.issue]);
      if (seen.has(key)) continue;
      seen.add(key);
      const status = item.resolved ? "用户已标处理" : "待核验";
      const sevTag = item.severity === "high" ? "P0/" : item.severity === "medium" ? "P1/" : "";
      lines.push(`- 第 ${round.round} 轮 [${sevTag}${status}]（${item.section}）${item.issue}`);
    }
  }
  return lines.length ? ["## 历史问题", ...lines].join("\n") : "";
}

export function formatReviewSources(body: PrdReviewRequestBody): string[] {
  // 重复段落保留在优先级最高的来源，正文始终独立供核对。
  const sources = [
    ["需求澄清结论", body.clarification, 8_000],
    ["补充规则", body.supplementedRequirement, 6_000],
    ["原始需求", body.requirement, 12_000],
  ] as const;
  const seen = new Set<string>();
  const sections: string[] = [];
  for (const [label, source, limit] of sources) {
    const text = typeof source === "string" ? source.trim().replace(/\r\n/g, "\n") : "";
    if (!text) continue;
    const excerpt = text.slice(0, limit);
    // 含代码围栏的来源整体比对，以保留代码内的空行及原样内容。
    const blocks = /^ {0,3}(?:`{3,}|~{3,})/m.test(excerpt)
      ? [excerpt]
      : excerpt.split(/\n(?:[ \t]*\n)+/);
    const unique = blocks.filter((block) => !seen.has(block));
    for (const block of unique) seen.add(block);
    const truncated = text.length > limit;
    if (unique.length || truncated) {
      const heading = truncated ? `${label}（仅前 ${limit} 字）` : label;
      sections.push(`## ${heading}\n${unique.join("\n\n") || "可见段落已在上述来源列出。"}`);
    }
  }
  return sections;
}

export function parseReviewJsonObject(rawOutput: string): Record<string, unknown> {
  const fence = rawOutput.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fence ? fence[1] : rawOutput).trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch (parseErr) {
    const objMatch = candidate.match(/\{[\s\S]*\}/);
    if (!objMatch) throw parseErr;
    parsed = JSON.parse(objMatch[0]);
  }

  if (Array.isArray(parsed)) {
    return { summary: "", issues: parsed };
  }
  if (!parsed || typeof parsed !== "object") {
    throw new SyntaxError("审查结果不是合法 JSON 对象");
  }
  return parsed as Record<string, unknown>;
}

export function normalizeChainMetrics(
  raw: unknown,
  issues: PrdReviewIssue[],
  fallbackGrade?: PrdChainMetrics["grade"]
): PrdChainMetrics {
  const rec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawGrade = typeof rec.grade === "string" ? rec.grade.trim().toUpperCase() : "";
  const grade: PrdChainMetrics["grade"] =
    rawGrade === "S" || rawGrade === "M" || rawGrade === "L" || rawGrade === "XL"
      ? rawGrade
      : fallbackGrade || "M";

  const baseScore =
    typeof rec.baseScore === "number" && Number.isFinite(rec.baseScore)
      ? Math.max(0, Math.min(85, Math.round(rec.baseScore * 10) / 10))
      : undefined;

  const p0Count = issues.filter((item) => item.severity === "high").length;
  const p1Count = issues.filter((item) => item.severity === "medium").length;

  const rawRating =
    typeof rec.completenessRating === "string"
      ? rec.completenessRating.trim().toUpperCase()
      : "";
  const completenessRating: PrdChainMetrics["completenessRating"] =
    rawRating === "A" || rawRating === "B" || rawRating === "C" || rawRating === "D"
      ? rawRating
      : undefined;

  const clarityDefects =
    typeof rec.clarityDefects === "number" && Number.isFinite(rec.clarityDefects)
      ? Math.max(0, Math.round(rec.clarityDefects))
      : undefined;

  const logicConclusion =
    typeof rec.logicConclusion === "string" && rec.logicConclusion.trim()
      ? rec.logicConclusion.trim()
      : undefined;

  let mappingRate =
    typeof rec.mappingRate === "string" && rec.mappingRate.trim()
      ? rec.mappingRate.trim()
      : undefined;
  if (typeof rec.mappingRate === "number" && Number.isFinite(rec.mappingRate)) {
    mappingRate = `${Math.max(0, Math.min(100, Math.round(rec.mappingRate)))}%`;
  }

  let mappingPass =
    typeof rec.mappingPass === "boolean" ? rec.mappingPass : undefined;
  if (mappingPass === undefined && mappingRate) {
    const pct = Number.parseFloat(mappingRate.replace("%", ""));
    if (Number.isFinite(pct)) {
      mappingPass = grade === "S" ? pct >= 90 : pct >= 100;
    }
  }

  const pitfallHits = Array.isArray(rec.pitfallHits)
    ? rec.pitfallHits
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .slice(0, 10)
    : undefined;

  return {
    grade,
    ...(baseScore !== undefined ? { baseScore } : {}),
    p0Count,
    p1Count,
    ...(completenessRating ? { completenessRating } : {}),
    ...(clarityDefects !== undefined ? { clarityDefects } : {}),
    ...(logicConclusion ? { logicConclusion } : {}),
    ...(mappingRate ? { mappingRate } : {}),
    ...(mappingPass !== undefined ? { mappingPass } : {}),
    ...(pitfallHits && pitfallHits.length > 0 ? { pitfallHits } : {}),
  };
}
