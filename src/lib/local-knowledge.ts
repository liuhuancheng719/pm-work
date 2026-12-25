import { execFile } from "node:child_process";
import fs from "fs/promises";
import path from "path";
import { promisify } from "node:util";
import mammoth from "mammoth";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import type { CodeMatchItem, KnowledgeBaseItem } from "@/types/workbench";

const execFileAsync = promisify(execFile);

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

interface CachedDocEntry {
  mtimeMs: number;
  size: number;
  text: string;
}

const MAX_DOC_CACHE_ENTRIES = 500;
const docTextCache = new Map<string, CachedDocEntry>();

async function readDocText(fullPath: string, ext: string): Promise<string> {
  const fileStat = await fs.stat(fullPath);
  const maxBytes = ext === ".docx" ? MAX_DOCX_BYTES : MAX_FILE_BYTES;
  if (fileStat.size > maxBytes) return "";

  const cached = docTextCache.get(fullPath);
  if (cached && cached.mtimeMs === fileStat.mtimeMs && cached.size === fileStat.size) {
    // Refresh insertion order for simple LRU eviction
    docTextCache.delete(fullPath);
    docTextCache.set(fullPath, cached);
    return cached.text;
  }

  let text = "";
  if (ext === ".docx") {
    const result = await mammoth.extractRawText({ path: fullPath });
    text = result.value || "";
  } else {
    text = await fs.readFile(fullPath, "utf-8");
  }

  if (docTextCache.size >= MAX_DOC_CACHE_ENTRIES) {
    const oldestKey = docTextCache.keys().next().value;
    if (oldestKey !== undefined) docTextCache.delete(oldestKey);
  }
  docTextCache.set(fullPath, {
    mtimeMs: fileStat.mtimeMs,
    size: fileStat.size,
    text,
  });
  return text;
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

export function isValidGitUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("-") || /[\s\r\n\0]/.test(trimmed)) {
    return false;
  }
  const scheme = /^(?:https?|ssh|git):\/\//i.exec(trimmed);
  if (scheme) {
    const authority = trimmed.slice(scheme[0].length).split(/[/?#]/, 1)[0];
    if (!authority || authority.includes("@") || trimmed.includes("\\")) return false;
    try {
      return Boolean(new URL(trimmed).hostname);
    } catch {
      return false;
    }
  }
  return /^[a-zA-Z0-9._-]+@[^:@/\\\s]+:.+$/.test(trimmed);
}

export function getGitKnowledgeRepoDir(id: string): string {
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(getWorkbenchDataDir(), "knowledge-repos", safeId);
}

async function runGit(args: string[], timeout = 60_000): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", args, {
      timeout,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return stdout.trim();
  } catch (err) {
    const msg =
      err && typeof err === "object" && "stderr" in err && typeof err.stderr === "string"
        ? err.stderr.trim()
        : "";
    const detail = msg || (err instanceof Error ? err.message : "Git 操作失败");
    throw new Error(detail.replace(/([a-z][\w+.-]*:\/\/)[^/\s"'<>?#]*@/gi, "$1[已隐藏]@"));
  }
}

export async function syncGitKnowledgeBase(
  item: KnowledgeBaseItem
): Promise<{ localDir: string; syncedAt: string }> {
  const repoUrl = item.location.trim();
  if (!isValidGitUrl(repoUrl)) {
    throw new Error("请使用不含内嵌凭据的 Git URL，或使用 git@主机:仓库路径");
  }
  const branch = item.branch?.trim() || "";
  if (branch.startsWith("-") || /[\s\r\n\0]/.test(branch)) {
    throw new Error("Git 分支名格式无效");
  }

  const localDir = getGitKnowledgeRepoDir(item.id);
  const gitDirExists = await fs
    .stat(path.join(localDir, ".git"))
    .then((s) => s.isDirectory())
    .catch(() => false);

  let needsClone = !gitDirExists;
  if (gitDirExists) {
    const currentOrigin = await runGit(["-C", localDir, "remote", "get-url", "origin"]).catch(
      () => ""
    );
    if (currentOrigin !== repoUrl) {
      await fs.rm(localDir, { recursive: true, force: true });
      needsClone = true;
    }
  }

  if (needsClone) {
    await fs.mkdir(path.dirname(localDir), { recursive: true });
    const cloneArgs = ["clone", "--depth", "1"];
    if (branch) {
      cloneArgs.push("--branch", branch);
    }
    cloneArgs.push(repoUrl, localDir);
    await runGit(cloneArgs);
  } else {
    const fetchArgs = ["-C", localDir, "fetch", "--depth", "1", "origin"];
    if (branch) {
      fetchArgs.push(branch);
    }
    await runGit(fetchArgs);
    await runGit(["-C", localDir, "reset", "--hard", "FETCH_HEAD"]);
  }

  return { localDir, syncedAt: new Date().toISOString() };
}

export async function removeGitKnowledgeRepo(id: string): Promise<void> {
  const localDir = getGitKnowledgeRepoDir(id);
  await fs.rm(localDir, { recursive: true, force: true }).catch(() => {});
}

export async function resolveKnowledgeBaseDir(item: KnowledgeBaseItem): Promise<string> {
  if (item.type === "local") {
    return path.resolve(item.location.trim());
  }
  const localDir = getGitKnowledgeRepoDir(item.id);
  const exists = await fs
    .stat(path.join(localDir, ".git"))
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) {
    await syncGitKnowledgeBase(item);
  }
  return localDir;
}

export async function searchMultipleKnowledgeBases(
  items: KnowledgeBaseItem[],
  query: string,
  maxItems = 8
): Promise<CodeMatchItem[]> {
  if (!items.length) return [];
  const allMatches: CodeMatchItem[] = [];
  const multi = items.length > 1;

  for (const item of items) {
    const dir = await resolveKnowledgeBaseDir(item);
    const matches = await searchLocalKnowledgeBase(dir, query, maxItems);
    for (const m of matches) {
      allMatches.push({
        ...m,
        filePath: multi ? `[${item.name}] ${m.filePath}` : m.filePath,
      });
    }
  }

  allMatches.sort((a, b) => b.score - a.score);
  return allMatches.slice(0, maxItems);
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
  for (let suffix = 1; ; suffix++) {
    const fileName = `${baseName}${suffix === 1 ? "" : `-${suffix}`}.md`;
    const filePath = path.join(resolvedRoot, fileName);
    try {
      await fs.writeFile(filePath, prdMarkdown, { encoding: "utf-8", flag: "wx" });
      return { filePath, fileName };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}
