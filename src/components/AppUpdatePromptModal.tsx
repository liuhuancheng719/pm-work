"use client";

import React, { useEffect, useState } from "react";
import { ArrowUpCircle, Clock, X } from "lucide-react";
import { getNativeBridge, type UpdaterState } from "@/components/AppUpdatePanel";

function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

interface PromptState {
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string;
  releaseUrl: string;
  downloadUrl: string;
  hasUpdate: boolean;
  status: string;
}

export function AppUpdatePromptModal() {
  const [updateInfo, setUpdateInfo] = useState<PromptState | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (
      process.env.NODE_ENV === "development" &&
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("previewUpdate") === "1"
    ) {
      setUpdateInfo({
        currentVersion: "0.2.3",
        latestVersion: "0.2.4",
        releaseNotes: [
          "- 新增从封面进入工作台后的居中更新提示弹窗，支持查看版本更新内容与版本号",
          "- 优化更新下载进度展示，点击「立即安装」后可在顶部栏及设置面板查看实时进度",
          "- 修复若干已知问题并提升整体稳定性",
        ].join("\n"),
        releaseUrl: "https://github.com/liuhuancheng/pm-workflow-workbench/releases",
        downloadUrl: "",
        hasUpdate: true,
        status: "available",
      });
      return;
    }

    const bridge = getNativeBridge();
    if (bridge) {
      const applyNativeState = (raw?: Partial<UpdaterState>) => {
        if (!raw) return;
        const status = raw.status || "idle";
        const hasUpdate = Boolean(raw.hasUpdate);
        if (!hasUpdate || status === "downloading" || status === "installing") {
          setUpdateInfo(null);
          return;
        }
        if (status === "available") {
          setUpdateInfo({
            currentVersion: normalizeVersion(raw.currentVersion || ""),
            latestVersion: normalizeVersion(raw.latestVersion || ""),
            releaseNotes: (raw.releaseNotes || "").trim(),
            releaseUrl: raw.releaseUrl || "",
            downloadUrl: raw.downloadUrl || "",
            hasUpdate: true,
            status,
          });
        }
      };

      if (window.__pmWorkUpdaterState) {
        applyNativeState(window.__pmWorkUpdaterState);
      }

      const onChange = (e: Event) => {
        const detail = (e as CustomEvent<Partial<UpdaterState>>).detail;
        applyNativeState(detail);
      };
      window.addEventListener("pmwork-updater-change", onChange);
      bridge.postMessage({ action: "getState" });
      return () => window.removeEventListener("pmwork-updater-change", onChange);
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/app/update", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          configured?: boolean;
          hasUpdate?: boolean;
          currentVersion?: string;
          latestVersion?: string;
          releaseNotes?: string;
          releaseUrl?: string;
          downloadUrl?: string;
        };
        if (cancelled || !data.configured || !data.hasUpdate) return;
        setUpdateInfo({
          currentVersion: normalizeVersion(data.currentVersion || ""),
          latestVersion: normalizeVersion(data.latestVersion || ""),
          releaseNotes: (data.releaseNotes || "").trim(),
          releaseUrl: data.releaseUrl || "",
          downloadUrl: data.downloadUrl || "",
          hasUpdate: true,
          status: "available",
        });
      } catch {
        // Ignore silent update check errors on entry
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const visible = Boolean(updateInfo && updateInfo.hasUpdate && !dismissed);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDismissed(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible]);

  if (!visible || !updateInfo) return null;

  const latestLabel = updateInfo.latestVersion ? `v${updateInfo.latestVersion}` : "最新版本";
  const currentLabel = updateInfo.currentVersion ? `v${updateInfo.currentVersion}` : "";

  const handleInstall = () => {
    setDismissed(true);
    const bridge = getNativeBridge();
    if (bridge) {
      bridge.postMessage({ action: "install" });
      return;
    }
    const target = updateInfo.downloadUrl || updateInfo.releaseUrl;
    if (target) {
      window.open(target, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`发现新版本 ${latestLabel}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) setDismissed(true);
      }}
    >
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-black/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#18181b] text-white">
              <ArrowUpCircle className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#18181b]">
                  发现新版本
                </h2>
                <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 font-mono text-[11px] font-medium text-[#52525b]">
                  {latestLabel}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#71717a]">
                {currentLabel
                  ? `当前版本 ${currentLabel}，是否立即下载并安装更新？`
                  : "是否立即下载并安装更新？"}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="稍后更新"
            onClick={() => setDismissed(true)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#71717a] transition hover:bg-black/[0.05] hover:text-[#18181b]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-2 text-xs font-semibold text-[#18181b]">
            本次更新内容
          </div>
          {updateInfo.releaseNotes ? (
            <div className="whitespace-pre-wrap text-xs leading-relaxed text-[#27272a]">
              {updateInfo.releaseNotes}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-[#71717a]">
              暂未提供详细更新说明，你可以点击「立即安装」直接更新，或查看 Release 页面了解详情。
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-black/[0.06] bg-[#fafafa] px-5 py-3">
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-4 py-2 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5] hover:text-[#18181b]"
          >
            <Clock className="h-3.5 w-3.5" />
            <span>稍后更新</span>
          </button>
          <button
            type="button"
            onClick={handleInstall}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#27272a]"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            <span>立即安装</span>
          </button>
        </div>
      </div>
    </div>
  );
}
