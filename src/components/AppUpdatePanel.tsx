"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";

export type NativeUpdaterStatus =
  | "idle"
  | "checking"
  | "upToDate"
  | "available"
  | "downloading"
  | "installing"
  | "error"
  | "unconfigured";

export interface UpdaterState {
  isDesktopApp: boolean;
  currentVersion: string;
  repo: string;
  configured: boolean;
  status: NativeUpdaterStatus;
  hasUpdate: boolean;
  latestVersion: string;
  releaseNotes: string;
  releaseUrl: string;
  downloadUrl: string;
  progress: number;
  statusMessage: string;
  error: string;
}

interface NativeMessageHandler {
  postMessage: (msg: Record<string, unknown>) => void;
}

declare global {
  interface Window {
    __pmWorkUpdaterState?: Partial<UpdaterState>;
    chrome?: {
      webview?: NativeMessageHandler;
    };
    webkit?: {
      messageHandlers?: {
        pmWorkUpdater?: NativeMessageHandler;
      };
    };
  }
}

export function getNativeBridge(): NativeMessageHandler | null {
  if (typeof window === "undefined") return null;
  return window.webkit?.messageHandlers?.pmWorkUpdater ?? window.chrome?.webview ?? null;
}

const INITIAL_STATE: UpdaterState = {
  isDesktopApp: false,
  currentVersion: "",
  repo: "",
  configured: false,
  status: "idle",
  hasUpdate: false,
  latestVersion: "",
  releaseNotes: "",
  releaseUrl: "",
  downloadUrl: "",
  progress: 0,
  statusMessage: "",
  error: "",
};

function mergeNativeState(raw?: Partial<UpdaterState>): UpdaterState {
  return {
    ...INITIAL_STATE,
    ...raw,
    isDesktopApp: true,
  };
}

export function useAppUpdateBadge(): boolean {
  const [hasUpdate, setHasUpdate] = useState(false);

  useEffect(() => {
    const bridge = getNativeBridge();
    if (bridge) {
      if (window.__pmWorkUpdaterState?.hasUpdate) {
        setHasUpdate(true);
      }
      const onChange = (e: Event) => {
        const detail = (e as CustomEvent<Partial<UpdaterState>>).detail;
        setHasUpdate(Boolean(detail?.hasUpdate));
      };
      window.addEventListener("pmwork-updater-change", onChange);
      bridge.postMessage({ action: "getState" });
      return () => window.removeEventListener("pmwork-updater-change", onChange);
    }
  }, []);

  return hasUpdate;
}

export function AppUpdatePanel() {
  const [state, setState] = useState<UpdaterState>(INITIAL_STATE);

  const checkWebUpdate = useCallback(async (metaOnly = false) => {
    setState((prev) => ({
      ...prev,
      status: metaOnly ? prev.status : "checking",
      error: "",
    }));
    try {
      const res = await fetch(
        metaOnly ? "/api/app/update?meta=1" : "/api/app/update",
        { cache: "no-store" }
      );
      const data = await res.json();
      setState({
        isDesktopApp: false,
        currentVersion: data.currentVersion || "0.1.0",
        repo: data.repo || "",
        configured: Boolean(data.configured),
        status: !data.configured
          ? "unconfigured"
          : metaOnly
            ? "idle"
            : data.error
              ? "error"
              : data.hasUpdate
                ? "available"
                : "upToDate",
        hasUpdate: Boolean(data.hasUpdate),
        latestVersion: data.latestVersion || data.currentVersion || "",
        releaseNotes: data.releaseNotes || "",
        releaseUrl: data.releaseUrl || "",
        downloadUrl: data.downloadUrl || "",
        progress: 0,
        statusMessage: "",
        error: data.error || "",
      });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        status: "error",
        error: err instanceof Error ? err.message : "检查更新失败",
      }));
    }
  }, []);

  useEffect(() => {
    const bridge = getNativeBridge();
    if (bridge) {
      if (window.__pmWorkUpdaterState) {
        setState(mergeNativeState(window.__pmWorkUpdaterState));
      }
      const onChange = (e: Event) => {
        const detail = (e as CustomEvent<Partial<UpdaterState>>).detail;
        if (detail) {
          setState(mergeNativeState(detail));
        }
      };
      window.addEventListener("pmwork-updater-change", onChange);
      bridge.postMessage({ action: "getState" });
      return () => window.removeEventListener("pmwork-updater-change", onChange);
    }
    void checkWebUpdate(true);
  }, [checkWebUpdate]);

  const handleCheckUpdate = () => {
    const bridge = getNativeBridge();
    if (bridge) {
      bridge.postMessage({ action: "check" });
    } else {
      void checkWebUpdate(false);
    }
  };

  const handleInstallUpdate = () => {
    const bridge = getNativeBridge();
    if (bridge) {
      bridge.postMessage({ action: "install" });
      return;
    }
    const target = state.downloadUrl || state.releaseUrl;
    if (target) {
      window.open(target, "_blank", "noopener,noreferrer");
    }
  };

  const isBusy =
    state.status === "checking" ||
    state.status === "downloading" ||
    state.status === "installing";

  const versionLabel = state.currentVersion
    ? `v${state.currentVersion.replace(/^v/i, "")}`
    : "—";

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-black/[0.08] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[#18181b]">PM Work</h3>
              <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 font-mono text-[11px] font-medium text-[#52525b]">
                {versionLabel}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#71717a]">
              {state.status === "checking"
                ? "正在检查最新版本…"
                : state.status === "downloading"
                  ? state.statusMessage ||
                    `正在下载新版本 (${Math.round(state.progress)}%)…`
                  : state.status === "installing"
                    ? state.statusMessage || "正在替换应用并准备重启…"
                    : state.hasUpdate
                      ? `发现新版本 v${state.latestVersion.replace(/^v/i, "")}，可立即更新`
                      : state.status === "upToDate"
                        ? "当前已是最新版本"
                        : state.status === "unconfigured"
                          ? "尚未配置 GitHub 发布仓库（请在 package.json 的 pmWork.githubRepo 中填写）"
                          : "产品经理工作台桌面应用"}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleCheckUpdate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3.5 py-2 text-xs font-medium text-[#18181b] transition hover:bg-[#f4f4f5] disabled:opacity-50"
            >
              {state.status === "checking" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>检查更新</span>
            </button>

            {state.hasUpdate && (
              <button
                type="button"
                disabled={
                  state.status === "downloading" ||
                  state.status === "installing"
                }
                onClick={handleInstallUpdate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:opacity-50"
              >
                {state.status === "downloading" ||
                state.status === "installing" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowUpCircle className="h-3.5 w-3.5" />
                )}
                <span>
                  {state.status === "downloading"
                    ? `下载中 ${Math.round(state.progress)}%`
                    : state.status === "installing"
                      ? "安装中…"
                      : "立即更新"}
                </span>
              </button>
            )}
          </div>
        </div>

        {state.status === "downloading" && (
          <div className="mt-4">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#f4f4f5]">
              <div
                className="h-full rounded-full bg-[#18181b] transition-all duration-200"
                style={{ width: `${Math.max(4, Math.min(100, state.progress))}%` }}
              />
            </div>
          </div>
        )}

        {state.status === "upToDate" && !state.error && (
          <div className="mt-4 flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>当前版本 {versionLabel} 已是最新，无需更新。</span>
          </div>
        )}

        {state.error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
            {state.error}
          </div>
        )}

        {state.hasUpdate && (state.releaseNotes || state.releaseUrl) && (
          <div className="mt-4 rounded-xl border border-black/[0.06] bg-[#fafafa] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#18181b]">
                v{state.latestVersion.replace(/^v/i, "")} 更新内容
              </span>
              {state.releaseUrl && (
                <a
                  href={state.releaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#52525b] hover:text-[#18181b]"
                >
                  <span>查看 Release</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {state.releaseNotes && (
              <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#52525b]">
                {state.releaseNotes}
              </pre>
            )}
          </div>
        )}
      </div>

      {state.repo && (
        <div className="rounded-2xl border border-black/[0.06] bg-[#fafafa] px-4 py-3 text-xs text-[#71717a]">
          更新来源：
          <span className="ml-1 font-mono text-[#3f3f46]">
            github.com/{state.repo}
          </span>
        </div>
      )}
    </div>
  );
}
