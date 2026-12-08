"use client";

import React, { useEffect, useRef, useState } from "react";
import { ExternalLink, Sparkles, X } from "lucide-react";

interface WhatsNewModalProps {
  configLoaded: boolean;
  lastSeenAppVersion: string;
  onMarkVersionSeen: (version: string) => Promise<void> | void;
}

interface ReleasePayload {
  version: string;
  releaseNotes: string;
  releaseUrl: string;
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

export function WhatsNewModal({
  configLoaded,
  lastSeenAppVersion,
  onMarkVersionSeen,
}: WhatsNewModalProps) {
  const [release, setRelease] = useState<ReleasePayload | null>(null);
  const checkedRef = useRef(false);

  useEffect(() => {
    if (!configLoaded || checkedRef.current) return;
    checkedRef.current = true;
    let cancelled = false;

    (async () => {
      try {
        const metaRes = await fetch("/api/app/update?meta=1", { cache: "no-store" });
        if (!metaRes.ok || cancelled) return;
        const meta = (await metaRes.json()) as { currentVersion?: string; releaseUrl?: string };
        const currentVer = normalizeVersion(meta.currentVersion || "");
        if (!currentVer) return;

        const seenVer = normalizeVersion(lastSeenAppVersion || "");
        // First-time install: record baseline version silently without showing a modal
        if (!seenVer) {
          await onMarkVersionSeen(currentVer);
          return;
        }

        // Only show "What's New" when upgraded to a newer version
        if (!isNewerVersion(currentVer, seenVer)) {
          return;
        }

        let releaseNotes = "";
        let releaseUrl = meta.releaseUrl || "";
        try {
          const notesRes = await fetch("/api/app/update?release=current", { cache: "no-store" });
          if (notesRes.ok) {
            const notesData = (await notesRes.json()) as {
              releaseNotes?: string;
              releaseUrl?: string;
            };
            releaseNotes = (notesData.releaseNotes || "").trim();
            if (notesData.releaseUrl) releaseUrl = notesData.releaseUrl;
          }
        } catch {
          // Fall back to empty notes if offline
        }

        if (!cancelled) {
          setRelease({
            version: currentVer,
            releaseNotes,
            releaseUrl,
          });
        }
      } catch {
        // Ignore version check errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [configLoaded, lastSeenAppVersion, onMarkVersionSeen]);

  const handleClose = () => {
    if (!release) return;
    const versionToMark = release.version;
    setRelease(null);
    void onMarkVersionSeen(versionToMark);
  };

  useEffect(() => {
    if (!release) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [release]);

  if (!release) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`PM Work 已更新至 v${release.version}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-black/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#18181b] text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#18181b]">
                  PM Work 已更新
                </h2>
                <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 font-mono text-[11px] font-medium text-[#52525b]">
                  v{release.version}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#71717a]">以下是本次版本的主要更新内容</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="关闭更新说明"
            onClick={handleClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#71717a] transition hover:bg-black/[0.05] hover:text-[#18181b]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {release.releaseNotes ? (
            <div className="whitespace-pre-wrap text-xs leading-relaxed text-[#27272a]">
              {release.releaseNotes}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-[#71717a]">
              已成功升级到 v{release.version}。当前未能获取在线更新日志，你可以稍后前往 GitHub Releases 查看完整变更说明。
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-black/[0.06] bg-[#fafafa] px-5 py-3">
          {release.releaseUrl ? (
            <a
              href={release.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#52525b] transition hover:text-[#18181b]"
            >
              <span>查看完整发布说明</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={handleClose}
            className="rounded-xl bg-[#18181b] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#27272a]"
          >
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}
