import fs from "fs/promises";
import path from "path";
import mammoth from "mammoth";
import type { CodeMatchItem } from "@/types/workbench";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".obsidian",
  ".trash",
  ".idea",
  ".vscode",
  "dist",
  "build",
  "out",
  "__pycache__",
]);

const TEXT_EXTENSIONS = new Set([
  ".md",
  ".markdown",
  ".mdx",
  ".txt",
  ".json",
  ".yaml",
  ".yml",
  ".csv",
]);

const MAX_FILE_BYTES = 512 * 1024;
const MAX_DOCX_BYTES = 4 * 1024 * 1024;
const MAX_SCAN_FILES = 600;
const MAX_SCAN_DEPTH = 6;
const SNIPPET_CHARS = 1200;

function extractKeywords(text: string): string[] {
  const words = new Set<string>();
  const latinMatches = text.toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,}/g) ?? [];
  for (const w of latinMatches) {
    words.add(w);
  }
  const chineseRuns = text.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  for (const run of chineseRuns) {
    if (run.length <= 6) {
      words.add(run);
    }
    for (let i = 0; i <= run.length - 2; i++) {
      words.add(run.slice(i, i + 2));
    }
    for (let i = 0; i <= run.length - 3; i++) {
      words.add(run.slice(i, i + 3));
    }
  }
  return Array.from(words).slice(0, 60);
}

function buildRelevantSnippet(content: string, keywords: string[]): string {
  const trimmed = content.trim();
  if (trimmed.length <= SNIPPET_CHARS) return trimmed;

  const lower = trimmed.toLowerCase();
  let bestPos = -1;
  for (const kw of keywords) {
    const idx = lower.indexOf(kw);
    if (idx !== -1 && (bestPos === -1 || idx < bestPos)) {
      bestPos = idx;
    }
  }

  if (bestPos <= 120) {
    return trimmed.slice(0, SNIPPET_CHARS);
  }
  const start = Math.max(0, bestPos - 200);
  const prefix = start > 0 ? "…" : "";
  const end = Math.min(trimmed.length, start + SNIPPET_CHARS);
  const suffix = end < trimmed.length ? "…" : "";
  return `${prefix}${trimmed.slice(start, end)}${suffix}`;
}

async function readDocText(fullPath: string, ext: string): Promise<string> {
  const fileStat = await fs.stat(fullPath);
  if (ext === ".docx") {
    if (fileStat.size > MAX_DOCX_BYTES) return "";
    const result = await mammoth.extractRawText({ path: fullPath });
    return result.value || "";
  }
  if (fileStat.size > MAX_FILE_BYTES) return "";
  return fs.readFile(fullPath, "utf-8");
}

export async function searchLocalKnowledgeBase(
  rootDir: string,
  query: string,
  maxItems = 6
): Promise<CodeMatchItem[]> {
  const resolvedRoot = path.resolve(rootDir.trim());
  const stat = await fs.stat(resolvedRoot).catch(() => null);
  if (!stat?.isDirectory()) {
    throw new Error("本地知识库目录不存在或不是有效的文件夹");
  }

  const keywords = extractKeywords(query);
  if (!keywords.length) return [];

  let scanned = 0;
  const scored: CodeMatchItem[] = [];

  async function walk(dir: string, depth: number) {
    if (depth > MAX_SCAN_DEPTH || scanned >= MAX_SCAN_FILES) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (scanned >= MAX_SCAN_FILES) break;
      if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) continue;

      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (!TEXT_EXTENSIONS.has(ext) && ext !== ".docx") continue;
      scanned += 1;

      try {
        const content = await readDocText(fullPath, ext);
        if (!content.trim()) continue;
        const relPath = path.relative(resolvedRoot, fullPath);
        const lowerPath = relPath.toLowerCase();
        const lowerContent = content.toLowerCase();

        let score = 0;
        const matchedKeywords: string[] = [];
        for (const kw of keywords) {
          const inPath = lowerPath.includes(kw);
          const inContent = lowerContent.includes(kw);
          if (inPath) score += 4;
          if (inContent) {
            score += kw.length >= 3 ? 2 : 1;
            matchedKeywords.push(kw);
          }
        }

        if (score > 0) {
          scored.push({
            filePath: relPath,
            snippet: buildRelevantSnippet(content, matchedKeywords.length ? matchedKeywords : keywords),
            score,
          });
        }
      } catch {
        // Ignore unreadable files
      }
    }
  }

  await walk(resolvedRoot, 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxItems);
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/\.+$/g, "")
    .slice(0, 80)
    .trim();
  return cleaned || "未命名PRD";
}

function formatDateStamp(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

export async function archivePrdToDirectory(
  rootDir: string,
  title: string,
  prdMarkdown: string
): Promise<{ filePath: string; fileName: string }> {
  const resolvedRoot = path.resolve(rootDir.trim());
  const stat = await fs.stat(resolvedRoot).catch(() => null);
  if (!stat?.isDirectory()) {
    throw new Error("PRD 沉淀目录不存在或不是有效的文件夹");
  }

  const baseName = `${sanitizeFileName(title)}-${formatDateStamp()}`;
  let fileName = `${baseName}.md`;
  let targetPath = path.join(resolvedRoot, fileName);

  for (let suffix = 2; suffix <= 99; suffix++) {
    const exists = await fs.access(targetPath).then(() => true, () => false);
    if (!exists) break;
    fileName = `${baseName}-${suffix}.md`;
    targetPath = path.join(resolvedRoot, fileName);
  }

  await fs.writeFile(targetPath, prdMarkdown, "utf-8");
  return { filePath: targetPath, fileName };
}
