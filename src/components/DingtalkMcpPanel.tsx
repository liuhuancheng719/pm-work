"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { PublicDingtalkMcpConfig, PublicWorkbenchConfig } from "@/types/workbench";

interface DingtalkMcpPanelProps {
  dingtalkMcp: PublicDingtalkMcpConfig | null | undefined;
  onConfigUpdated: (nextConfig: PublicWorkbenchConfig) => void;
}

export function DingtalkMcpPanel({
  dingtalkMcp,
  onConfigUpdated,
}: DingtalkMcpPanelProps) {
  const [rawConfig, setRawConfig] = useState("");
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const busy = saving || verifying || deleting;

  async function handleSave() {
    const trimmed = rawConfig.trim();
    if (!trimmed) {
      setError("请粘贴钉钉文档 MCP 的 JSON 配置");
      return;
    }
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch("/api/dingtalk-mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawConfig: trimmed }),
      });
      const json = (await res.json()) as PublicWorkbenchConfig & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "钉钉文档 MCP 连接校验失败");
      }
      onConfigUpdated(json);
      setRawConfig("");
      setSuccess(`连接成功，已发现 ${json.dingtalkMcp?.toolCount ?? 0} 个可用工具`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "连接校验失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleVerify() {
    setVerifying(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch("/api/dingtalk-mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify" }),
      });
      const json = (await res.json()) as PublicWorkbenchConfig & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "重新校验失败");
      }
      onConfigUpdated(json);
      setSuccess(`校验通过，当前可用 ${json.dingtalkMcp?.toolCount ?? 0} 个工具`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "重新校验失败");
    } finally {
      setVerifying(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch("/api/dingtalk-mcp", { method: "DELETE" });
      const json = (await res.json()) as PublicWorkbenchConfig & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "清除配置失败");
      }
      onConfigUpdated(json);
      setRawConfig("");
      setSuccess("已清除钉钉文档 MCP 配置");
    } catch (err) {
      setError(err instanceof Error ? err.message : "清除配置失败");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#18181b]">钉钉文档 MCP</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#71717a]">
            粘贴钉钉文档 MCP 的 JSON 配置，用于将第 4 步最终 PRD 一键导入至钉钉文档。
          </p>
        </div>
        <a
          href="https://mcp.dingtalk.com"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-[9px] border border-black/[0.08] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#3f3f46] transition hover:bg-[#f4f4f5] hover:text-[#18181b]"
        >
          钉钉 MCP 广场
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
          {success}
        </div>
      )}

      {dingtalkMcp?.configured && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-black/[0.08] bg-[#fafafa] px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#18181b]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>已连接</span>
              <span className="text-[11px] font-normal text-[#71717a]">
                · {dingtalkMcp.toolCount} 个工具
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-[#71717a]">
              {dingtalkMcp.endpointSummary}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleVerify}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-[8px] border border-black/[0.08] bg-white px-2.5 py-1 text-[11px] font-medium text-[#3f3f46] transition hover:bg-[#f4f4f5] disabled:opacity-50"
            >
              {verifying ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              校验
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-[8px] border border-red-200/80 bg-white px-2.5 py-1 text-[11px] font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
            >
              {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
              清除
            </button>
          </div>
        </div>
      )}

      <div>
        <textarea
          value={rawConfig}
          onChange={(e) => setRawConfig(e.target.value)}
          rows={7}
          disabled={busy}
          placeholder={`{\n  "mcpServers": {\n    "钉钉文档": {\n      "url": "https://mcp-gw.dingtalk.com/mserver/xxxx?key=yyyy"\n    }\n  }\n}`}
          className="w-full rounded-[12px] border border-black/[0.1] bg-[#fafafa] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-[#18181b] outline-none focus:border-[#18181b] focus:bg-white"
        />
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#a1a1aa]">
            直接粘贴钉钉 MCP 的 JSON 配置即可（也兼容直接粘贴 URL）
          </span>
          <button
            type="button"
            onClick={handleSave}
            disabled={busy || !rawConfig.trim()}
            className="inline-flex items-center gap-1.5 rounded-[9px] bg-[#18181b] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#27272a] disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {saving ? "校验中…" : dingtalkMcp?.configured ? "更新并校验" : "校验并保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
