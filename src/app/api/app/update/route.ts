import { NextResponse } from "next/server";
import pkg from "../../../../../package.json";

export const dynamic = "force-dynamic";

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export interface AppUpdateInfo {
  currentVersion: string;
  repo: string;
  configured: boolean;
  hasUpdate: boolean;
  latestVersion: string;
  releaseNotes: string;
  releaseUrl: string;
  downloadUrl: string;
  assetName: string;
  checkedAt: string;
  error?: string;
}

function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

function isNewerVersion(latestRaw: string, currentRaw: string): boolean {
  const latest = normalizeVersion(latestRaw)
    .split("-")[0]
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  const current = normalizeVersion(currentRaw)
    .split("-")[0]
    .split(".")
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(latest.length, current.length, 3);
  for (let i = 0; i < len; i += 1) {
    const a = latest[i] ?? 0;
    const b = current[i] ?? 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return false;
}

function pickReleaseAsset(assets: GitHubReleaseAsset[]): GitHubReleaseAsset | undefined {
  const isWindows = process.platform === "win32";
  const candidates = assets.filter(
    (a) => a.name && a.browser_download_url && /(?<!dar)win/i.test(a.name) === isWindows
  );
  const priorities = isWindows
    ? [/win.*setup.*\.exe$/i, /\.exe$/i, /\.zip$/i]
    : [/arm64.*\.zip$/i, /\.zip$/i, /\.dmg$/i];
  for (const pattern of priorities) {
    const asset = candidates.find((a) => pattern.test(a.name || ""));
    if (asset) return asset;
  }
}

export async function GET(request: Request) {
  const currentVersion = pkg.version || "0.1.0";
  const pkgRepo =
    typeof (pkg as { pmWork?: { githubRepo?: string } }).pmWork?.githubRepo === "string"
      ? (pkg as { pmWork?: { githubRepo?: string } }).pmWork?.githubRepo?.trim() || ""
      : "";
  const repo = (process.env.PM_WORK_GITHUB_REPO || pkgRepo).trim();
  const checkedAt = new Date().toISOString();

  const { searchParams } = new URL(request.url);
  const metaOnly = searchParams.get("meta") === "1";
  const releaseCurrent = searchParams.get("release") === "current";

  if (releaseCurrent) {
    const cleanVer = normalizeVersion(currentVersion);
    const fallbackUrl = repo ? `https://github.com/${repo}/releases` : "";
    if (!repo) {
      return NextResponse.json({
        currentVersion: cleanVer,
        releaseNotes: "",
        releaseUrl: fallbackUrl,
        publishedAt: "",
      });
    }
    const headers = {
      Accept: "application/vnd.github+json",
      "User-Agent": `PM-Work/${cleanVer}`,
    };
    const fetchRelease = async (endpoint: string): Promise<GitHubReleaseResponse | null> => {
      try {
        const res = await fetch(endpoint, {
          headers,
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return null;
        return (await res.json()) as GitHubReleaseResponse;
      } catch {
        return null;
      }
    };
    const release =
      (await fetchRelease(`https://api.github.com/repos/${repo}/releases/tags/v${cleanVer}`)) ||
      (await fetchRelease(`https://api.github.com/repos/${repo}/releases/tags/${cleanVer}`));
    return NextResponse.json({
      currentVersion: cleanVer,
      releaseNotes: (release?.body || "").trim(),
      releaseUrl: release?.html_url || fallbackUrl,
      publishedAt: release?.published_at || "",
    });
  }

  if (!repo || metaOnly) {
    const payload: AppUpdateInfo = {
      currentVersion,
      repo,
      configured: Boolean(repo),
      hasUpdate: false,
      latestVersion: currentVersion,
      releaseNotes: "",
      releaseUrl: repo ? `https://github.com/${repo}/releases` : "",
      downloadUrl: "",
      assetName: "",
      checkedAt,
    };
    return NextResponse.json(payload);
  }

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": `PM-Work/${currentVersion}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });

    if (res.status === 404) {
      const payload: AppUpdateInfo = {
        currentVersion,
        repo,
        configured: true,
        hasUpdate: false,
        latestVersion: currentVersion,
        releaseNotes: "",
        releaseUrl: `https://github.com/${repo}/releases`,
        downloadUrl: "",
        assetName: "",
        checkedAt,
      };
      return NextResponse.json(payload);
    }

    if (!res.ok) {
      throw new Error(`GitHub API 返回状态 ${res.status}`);
    }

    const release = (await res.json()) as GitHubReleaseResponse;
    const latestVersion = normalizeVersion(release.tag_name || release.name || currentVersion);
    const hasUpdate = isNewerVersion(latestVersion, currentVersion);
    const asset = pickReleaseAsset(release.assets || []);

    const payload: AppUpdateInfo = {
      currentVersion,
      repo,
      configured: true,
      hasUpdate,
      latestVersion,
      releaseNotes: (release.body || "").trim(),
      releaseUrl: release.html_url || `https://github.com/${repo}/releases`,
      downloadUrl: asset?.browser_download_url || release.html_url || "",
      assetName: asset?.name || "",
      checkedAt,
    };
    return NextResponse.json(payload);
  } catch (err) {
    const payload: AppUpdateInfo = {
      currentVersion,
      repo,
      configured: true,
      hasUpdate: false,
      latestVersion: currentVersion,
      releaseNotes: "",
      releaseUrl: `https://github.com/${repo}/releases`,
      downloadUrl: "",
      assetName: "",
      checkedAt,
      error: err instanceof Error ? err.message : "检查更新失败",
    };
    return NextResponse.json(payload, { status: 200 });
  }
}
