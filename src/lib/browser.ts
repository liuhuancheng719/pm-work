import { existsSync } from "node:fs";
import { readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";

const lastPrunedAt = new Map<string, number>();
const BROWSER_IDLE_TTL_MS = 60_000;

interface BrowserPoolState {
  browser?: import("playwright-core").Browser;
  launching?: Promise<import("playwright-core").Browser>;
  executablePath?: string;
  activeJobs: number;
  idleTimer?: ReturnType<typeof setTimeout>;
}

const globalBrowserPool = globalThis as typeof globalThis & {
  __pmWorkBrowserPool?: BrowserPoolState;
};

function getPoolState(): BrowserPoolState {
  return (
    globalBrowserPool.__pmWorkBrowserPool ??
    (globalBrowserPool.__pmWorkBrowserPool = { activeJobs: 0 })
  );
}

export async function acquirePooledBrowser(
  executablePath: string
): Promise<import("playwright-core").Browser> {
  const pool = getPoolState();
  if (pool.idleTimer) {
    clearTimeout(pool.idleTimer);
    pool.idleTimer = undefined;
  }

  if (
    pool.browser &&
    pool.browser.isConnected() &&
    pool.executablePath === executablePath
  ) {
    pool.activeJobs += 1;
    return pool.browser;
  }

  if (pool.launching && pool.executablePath === executablePath) {
    const b = await pool.launching;
    pool.activeJobs += 1;
    return b;
  }

  if (pool.browser) {
    await pool.browser.close().catch(() => {});
    pool.browser = undefined;
  }

  pool.executablePath = executablePath;
  const launchArgs = ["--disable-gpu", "--disable-dev-shm-usage"];
  if (process.platform === "linux") {
    launchArgs.push("--no-sandbox");
  }

  const launchPromise = (async () => {
    const { chromium } = await import("playwright-core");
    const launched = await chromium.launch({
      executablePath,
      headless: true,
      args: launchArgs,
    });
    launched.on("disconnected", () => {
      if (pool.browser === launched) {
        pool.browser = undefined;
      }
    });
    pool.browser = launched;
    return launched;
  })();

  pool.launching = launchPromise;
  try {
    const b = await launchPromise;
    pool.activeJobs += 1;
    return b;
  } finally {
    if (pool.launching === launchPromise) {
      pool.launching = undefined;
    }
  }
}

export function releasePooledBrowser(): void {
  const pool = getPoolState();
  pool.activeJobs = Math.max(0, pool.activeJobs - 1);
  if (pool.activeJobs > 0 || !pool.browser) return;
  if (pool.idleTimer) clearTimeout(pool.idleTimer);
  pool.idleTimer = setTimeout(() => {
    pool.idleTimer = undefined;
    if (pool.activeJobs === 0 && pool.browser) {
      const target = pool.browser;
      pool.browser = undefined;
      void target.close().catch(() => {});
    }
  }, BROWSER_IDLE_TTL_MS);
  pool.idleTimer.unref?.();
}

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
