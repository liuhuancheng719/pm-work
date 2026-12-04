import type {
  PrdChainMetrics,
  PrdReviewIssue,
  PrdReviewRound,
  PrdReviewSeverity,
} from "@/types/workbench";

export const MAX_PRD_REVIEW_CHARS = 60_000;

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
    items.push({
      id: `${idPrefix}${roundNumber}-${items.length + 1}`,
      severity: normalizeSeverity(rec.severity),
      section,
      anchorText,
      issue: issue || "此处表述需补充完善",
      suggestion: suggestion || "请按规范补充完整口径与示例。",
      resolved: false,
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
