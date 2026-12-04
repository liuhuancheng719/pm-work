"use client";

import React, { useEffect, useState } from "react";
import { ArrowUp, Check, Folder, FolderOpen, X } from "lucide-react";

interface FolderPickerModalProps {
  open: boolean;
  title: string;
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

interface BrowseResult {
  currentPath: string;
  parentPath: string | null;
  shortcuts: { label: string; path: string }[];
  dirs: { name: string; path: string }[];
}

export function FolderPickerModal({
  open,
  title,
  initialPath,
  onSelect,
  onClose,
}: FolderPickerModalProps) {
  const [data, setData] = useState<BrowseResult | null>(null);
  const [manualPath, setManualPath] = useState(initialPath || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const reqSeqRef = React.useRef(0);

  async function loadDir(target?: string) {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const url = target
        ? `/api/fs/browse?path=${encodeURIComponent(target)}`
        : "/api/fs/browse";
      const res = await fetch(url);
      const json = await res.json();
      if (seq !== reqSeqRef.current) return;
      if (!res.ok) throw new Error(json.error || "读取目录失败");
      setData(json);
      setManualPath(json.currentPath);
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : "读取目录失败");
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    if (!open) return;
    loadDir(initialPath || undefined);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, initialPath, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/25 p-4 backdrop-blur-md"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="mac-modal flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-[#18181b]">
            <FolderOpen className="h-4 w-4 text-[#52525b]" />
            <span>{title}</span>
          </div>
          <button
            onClick={onClose}
            className="mac-btn-icon p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-black/[0.08] bg-white/40 px-5 py-3">
          <div className="flex gap-2">
            <input
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") loadDir(manualPath);
              }}
              placeholder="输入或粘贴本地目录路径..."
              className="mac-input flex-1 px-3.5 py-2 font-mono text-xs"
            />
            <button
              onClick={() => loadDir(manualPath)}
              className="mac-btn-secondary px-3.5 py-1.5"
            >
              跳转
            </button>
            {data?.parentPath && (
              <button
                onClick={() => loadDir(data.parentPath!)}
                className="mac-btn-secondary px-3.5 py-1.5"
                title="返回上一级"
              >
                <ArrowUp className="h-3.5 w-3.5" />
                上级
              </button>
            )}
          </div>

          {data?.shortcuts && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {data.shortcuts.map((s) => (
                <button
                  key={s.path}
                  onClick={() => loadDir(s.path)}
                  className="mac-btn-subtle px-2.5 py-1"
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {error && (
            <div className="mb-3 rounded-xl border border-red-300/80 bg-red-50/85 px-3 py-2 text-xs text-red-800">
              {error}
            </div>
          )}
          {loading ? (
            <div className="py-12 text-center text-sm text-[#71717a]">正在读取目录...</div>
          ) : data?.dirs.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#71717a]">该目录下没有子文件夹</div>
          ) : (
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {data?.dirs.map((dir) => (
                <button
                  key={dir.path}
                  onClick={() => loadDir(dir.path)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs text-[#18181b] transition hover:bg-white/80 hover:text-[#09090b]"
                >
                  <Folder className="h-4 w-4 shrink-0 text-[#52525b]" />
                  <span className="truncate">{dir.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-black/[0.08] bg-white/45 px-5 py-3">
          <span className="max-w-md truncate font-mono text-xs text-[#71717a]">
            当前：{data?.currentPath || manualPath}
          </span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="mac-btn-secondary px-4 py-1.5"
            >
              取消
            </button>
            <button
              onClick={() => {
                const chosen = data?.currentPath || manualPath.trim();
                if (!chosen) return;
                onSelect(chosen);
                onClose();
              }}
              disabled={loading || !(data?.currentPath || manualPath.trim())}
              className="mac-btn-primary px-4 py-1.5"
            >
              <Check className="h-3.5 w-3.5" />
              选择此目录
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
