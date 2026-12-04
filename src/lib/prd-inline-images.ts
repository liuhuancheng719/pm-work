export interface InlineAssetHint {
  id: string;
  kind: "flowchart" | "ref" | "proto";
  figure?: number;
  title?: string;
  note?: string;
}

interface MarkdownSection {
  index: number;
  headingLine: number;
  headingText: string;
  endLine: number; // exclusive
  bodyText: string;
}

const TRAILING_SECTION_RE =
  /日志|提示汇总|提示信息|埋点|验收|附录|修订|变更记录|版本记录|名词解释|术语|参考资料|风险|排期|里程碑/;
const FLOWCHART_HEADING_RE =
  /流程图|业务流程|交互流程|整体流程|主流程|流程设计|流程说明|流程/;
const DESIGN_HEADING_RE =
  /原型|交互|界面|页面|弹窗|表单|功能设计|详细设计|需求详述|需求说明|功能需求|方案设计|改造|方案|功能/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractKeywords(text: string): string[] {
  const cleaned = text
    .replace(/[，。、：；！？（）()【】\[\]"'“”‘’\s,.:;!?/_-]+/g, " ")
    .trim();
  if (!cleaned) return [];
  const words = new Set<string>();
  for (const part of cleaned.split(/\s+/)) {
    if (part.length >= 2) {
      words.add(part.toLowerCase());
      // Extract 2-char Chinese n-grams for fuzzy matching on Chinese phrases
      if (/^[\u4e00-\u9fa5]{4,}$/.test(part)) {
        for (let i = 0; i <= part.length - 2; i += 2) {
          words.add(part.slice(i, i + 2));
        }
      }
    }
  }
  return Array.from(words).slice(0, 24);
}

function parseMarkdownSections(lines: string[]): {
  sections: MarkdownSection[];
  inCodeFence: boolean[];
} {
  const inCodeFence: boolean[] = new Array(lines.length).fill(false);
  let inside = false;
  const headingIndices: { line: number; text: string }[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^```/.test(trimmed)) {
      inCodeFence[i] = true;
      inside = !inside;
      continue;
    }
    inCodeFence[i] = inside;
    if (!inside) {
      const m = trimmed.match(/^#{1,6}\s+(.+)$/);
      if (m) {
        headingIndices.push({ line: i, text: m[1].trim() });
      }
    }
  }

  const sections: MarkdownSection[] = headingIndices.map((h, idx) => {
    const endLine =
      idx + 1 < headingIndices.length ? headingIndices[idx + 1].line : lines.length;
    const bodyText = lines.slice(h.line + 1, endLine).join("\n");
    return {
      index: idx,
      headingLine: h.line,
      headingText: h.text,
      endLine,
      bodyText,
    };
  });

  return { sections, inCodeFence };
}

/**
 * Find a safe line index inside [startLine, endLine) to insert a standalone image block
 * without splitting a Markdown table or fenced code block.
 */
function findSafeInsertLine(
  lines: string[],
  inCodeFence: boolean[],
  startLine: number,
  endLine: number,
  preferNearStart = false
): number {
  const isTableLine = (idx: number) => /^\s*\|/.test(lines[idx] ?? "");

  if (preferNearStart) {
    // Insert right after the first non-empty paragraph after the heading (skipping tables/code)
    let seenContent = false;
    for (let i = startLine; i < endLine; i++) {
      if (inCodeFence[i] || isTableLine(i)) continue;
      if (lines[i].trim()) {
        seenContent = true;
      } else if (seenContent) {
        return i;
      }
    }
  }

  // Default: insert at the end of the section (before trailing blank lines),
  // backing out if end is inside a code fence
  let pos = endLine;
  while (pos > startLine && !lines[pos - 1].trim()) {
    pos--;
  }
  while (pos > startLine && inCodeFence[pos - 1]) {
    pos--;
  }
  return Math.max(startLine, pos);
}

/**
 * Ensures every available visual asset has an inline {{IMAGE:id}} placeholder inside
 * the best-matching section of the Markdown (never dumped at the very bottom after logs/tips).
 */
export function ensureInlineImagePlaceholders(
  markdown: string,
  assets: InlineAssetHint[]
): string {
  if (!markdown.trim() || !assets.length) return markdown;

  const missing = assets.filter((asset) => {
    const tokenRe = new RegExp(`\\{\\{\\s*IMAGE\\s*:\\s*${escapeRegExp(asset.id)}\\s*\\}\\}`);
    if (tokenRe.test(markdown)) return false;
    if (asset.kind === "flowchart" && /```mermaid\b/i.test(markdown)) return false;
    return true;
  });

  if (!missing.length) return markdown;

  const lines = markdown.split(/\r?\n/);
  const { sections, inCodeFence } = parseMarkdownSections(lines);

  // Map from insertion line index -> ordered list of placeholder tokens to insert before that line
  const insertions = new Map<number, string[]>();
  const scheduleInsert = (lineIndex: number, token: string) => {
    const list = insertions.get(lineIndex) ?? [];
    list.push(token);
    insertions.set(lineIndex, list);
  };

  // Prefer non-title sections (skip top-level H1 if other sections exist)
  const candidateSections =
    sections.length > 1 && /^#\s+/.test(lines[sections[0].headingLine].trim())
      ? sections.slice(1)
      : sections;

  const nonTrailingSections = candidateSections.filter(
    (s) => !TRAILING_SECTION_RE.test(s.headingText)
  );
  const effectiveSections = nonTrailingSections.length
    ? nonTrailingSections
    : candidateSections;

  for (const asset of missing) {
    const token = `{{IMAGE:${asset.id}}}`;

    if (effectiveSections.length === 0) {
      scheduleInsert(lines.length, token);
      continue;
    }

    // 1. For reference screenshots, first check explicit mention like "图 1" or "图1"
    if (asset.kind === "ref" && typeof asset.figure === "number") {
      const refMentionRe = new RegExp(`图\\s*${asset.figure}(?!\\d)`);
      let mentionLine = -1;
      for (let i = 0; i < lines.length; i++) {
        if (!inCodeFence[i] && refMentionRe.test(lines[i])) {
          mentionLine = i;
          break;
        }
      }
      if (mentionLine >= 0) {
        // Walk past the current paragraph or Markdown table so we never split a table
        let target = mentionLine + 1;
        const inTable = /^\s*\|/.test(lines[mentionLine]);
        if (inTable) {
          while (target < lines.length && /^\s*\|/.test(lines[target])) target++;
        } else {
          while (
            target < lines.length &&
            lines[target].trim() &&
            !/^#{1,6}\s+/.test(lines[target].trim()) &&
            !/^\s*\|/.test(lines[target]) &&
            !inCodeFence[target]
          ) {
            target++;
          }
        }
        scheduleInsert(target, token);
        continue;
      }
    }

    // 2. Score sections semantically
    const keywords = extractKeywords(`${asset.title || ""} ${asset.note || ""}`);
    let bestSection = effectiveSections[0];
    let bestScore = -Infinity;

    for (const sec of effectiveSections) {
      let score = 0;
      const headingLower = sec.headingText.toLowerCase();
      const bodyLower = sec.bodyText.toLowerCase();

      if (asset.kind === "flowchart") {
        if (FLOWCHART_HEADING_RE.test(sec.headingText)) score += 120;
        else if (/方案|业务|设计|功能|需求/.test(sec.headingText)) score += 40;
        else if (/背景|概述|目标/.test(sec.headingText)) score += 15;
      } else {
        if (DESIGN_HEADING_RE.test(sec.headingText)) score += 45;
        if (asset.kind === "ref" && /现状|背景|原界面|旧版/.test(sec.headingText)) {
          score += 35;
        }
        if (asset.kind === "proto" && /原型|交互|界面|页面|设计|功能/.test(sec.headingText)) {
          score += 30;
        }
        for (const kw of keywords) {
          if (headingLower.includes(kw)) score += 18;
          else if (bodyLower.includes(kw)) score += 6;
        }
      }

      if (TRAILING_SECTION_RE.test(sec.headingText)) {
        score -= 100;
      }

      if (score > bestScore) {
        bestScore = score;
        bestSection = sec;
      }
    }

    const insertLine = findSafeInsertLine(
      lines,
      inCodeFence,
      bestSection.headingLine + 1,
      bestSection.endLine,
      asset.kind === "flowchart"
    );
    scheduleInsert(insertLine, token);
  }

  // Apply insertions from bottom to top so line indices remain valid
  const sortedIndices = Array.from(insertions.keys()).sort((a, b) => b - a);
  for (const idx of sortedIndices) {
    const tokens = insertions.get(idx) ?? [];
    const block = ["", ...tokens.flatMap((t) => [t, ""])];
    lines.splice(idx, 0, ...block);
  }

  return lines.join("\n").replace(/\n{4,}/g, "\n\n\n");
}
