import fs from "fs/promises";
import path from "path";
import type { CodeMatchItem } from "@/types/workbench";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "out",
  ".venv",
  "venv",
  "__pycache__",
  "target",
  ".idea",
  ".vscode",
]);

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".vue",
  ".py",
  ".go",
  ".java",
  ".kt",
  ".rs",
  ".sql",
  ".prisma",
  ".md",
  ".json",
]);

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);

function extractKeywords(text: string): string[] {
  const words = new Set<string>();
  const latinMatches = text.toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,}/g) ?? [];
  for (const w of latinMatches) {
    words.add(w);
  }
  const chineseRuns = text.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  for (const run of chineseRuns) {
    if (run.length <= 4) {
      words.add(run);
    }
    for (let i = 0; i <= run.length - 2; i++) {
      words.add(run.slice(i, i + 2));
    }
  }
  return Array.from(words).slice(0, 40);
}

export async function scanProjectCode(
  rootDir: string,
  requirement: string,
  maxFiles = 8
): Promise<{ fileTreeSample: string[]; matches: CodeMatchItem[] }> {
  const stat = await fs.stat(rootDir);
  if (!stat.isDirectory()) {
    throw new Error("所选路径不是有效的文件夹");
  }

  const keywords = extractKeywords(requirement);
  const allFiles: string[] = [];
  const scored: CodeMatchItem[] = [];

  async function walk(dir: string, depth: number) {
    if (depth > 5 || allFiles.length > 400) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
      if (IGNORED_DIRS.has(entry.name)) continue;

      const fullPath = path.join(dir, entry.name);
      const relPath = path.relative(rootDir, fullPath);

      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!CODE_EXTENSIONS.has(ext)) continue;
        allFiles.push(relPath);

        try {
          const fileStat = await fs.stat(fullPath);
          if (fileStat.size > 120 * 1024) continue;
          const content = await fs.readFile(fullPath, "utf-8");
          const lowerContent = content.toLowerCase();
          const lowerPath = relPath.toLowerCase();

          let score = 0;
          for (const kw of keywords) {
            if (lowerPath.includes(kw)) score += 3;
            if (lowerContent.includes(kw)) score += 1;
          }

          // Slightly prioritize route/api/schema/service/page files
          if (/(api|route|service|controller|model|schema|page|types)/i.test(relPath)) {
            score += 0.5;
          }

          if (score > 0 || scored.length < 4) {
            scored.push({
              filePath: relPath,
              snippet: content.slice(0, 1200),
              score,
            });
          }
        } catch {
          // Ignore unreadable files
        }
      }
    }
  }

  await walk(rootDir, 0);

  scored.sort((a, b) => b.score - a.score);
  return {
    fileTreeSample: allFiles.slice(0, 60),
    matches: scored.slice(0, maxFiles),
  };
}

export async function scanScreenshotKnowledgeBase(
  rootDir: string,
  query: string,
  maxItems = 30
): Promise<{ name: string; localPath: string; score: number }[]> {
  const stat = await fs.stat(rootDir);
  if (!stat.isDirectory()) {
    throw new Error("所选截图知识库路径不是有效的文件夹");
  }

  const keywords = extractKeywords(query);
  const results: { name: string; localPath: string; score: number }[] = [];

  async function walk(dir: string, depth: number) {
    if (depth > 4 || results.length > 200) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!IMAGE_EXTENSIONS.has(ext)) continue;
        const rel = path.relative(rootDir, fullPath).toLowerCase();
        let score = 0;
        for (const kw of keywords) {
          if (rel.includes(kw)) score += 2;
        }
        results.push({
          name: path.relative(rootDir, fullPath),
          localPath: fullPath,
          score,
        });
      }
    }
  }

  await walk(rootDir, 0);
  results.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return results.slice(0, maxItems);
}
