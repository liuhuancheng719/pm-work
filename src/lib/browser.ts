import { existsSync } from "node:fs";
import { readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";

const lastPrunedAt = new Map<string, number>();

export function findBrowserExecutable(): string | undefined {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter((item): item is string => Boolean(item));

  return candidates.find((path) => existsSync(path));
}

export async function pruneOldHtmlFiles(
  dir: string,
  maxAgeDays = 14,
  maxFiles = 100
): Promise<void> {
  const now = Date.now();
  const prev = lastPrunedAt.get(dir) ?? 0;
  if (now - prev < 3_600_000) return;
  lastPrunedAt.set(dir, now);

  try {
    const entries = await readdir(dir);
    const htmlFiles = entries.filter((name) => name.endsWith(".html"));
    if (!htmlFiles.length) return;

    const withTimes = await Promise.all(
      htmlFiles.map(async (name) => {
        const fullPath = join(dir, name);
        try {
          const info = await stat(fullPath);
          return { fullPath, mtimeMs: info.mtimeMs };
        } catch {
          return null;
        }
      })
    );

    const valid = withTimes
      .filter((item): item is { fullPath: string; mtimeMs: number } => Boolean(item))
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    const cutoff = now - maxAgeDays * 86_400_000;
    await Promise.all(
      valid.map((item, idx) => {
        if (idx >= maxFiles || item.mtimeMs < cutoff) {
          return unlink(item.fullPath).catch(() => {});
        }
        return Promise.resolve();
      })
    );
  } catch {
    // Cleanup must never interrupt main workflow
  }
}
