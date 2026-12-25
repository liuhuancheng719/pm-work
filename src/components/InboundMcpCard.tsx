"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, Loader2, RefreshCw, Webhook } from "lucide-react";

interface InboundMcpState {
  enabled: boolean;
  token: string;
}

function maskToken(token: string): string {
  if (!token) return "";
  if (token.length <= 12) return "••••••••";
  return `${token.slice(0, 8)}••••••••••••${token.slice(-4)}`;
}

export function InboundMcpCard() {
  const [config, setConfig] = useState<InboundMcpState | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<"" | "url" | "token" | "json">("");
  const [error, setError] = useState("");
  const [origin, setOrigin] = useState("http://127.0.0.1:3000");

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/mcp/inbound");
        const data = (await res.json()) as InboundMcpState & { error?: string };
        if (!res.ok) throw new Error(data.error || "读取对外 MCP 配置失败");
        if (!cancelled) setConfig({ enabled: data.enabled, token: data.token });
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "读取对外 MCP 配置失败");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const endpointUrl = `${origin}/mcp`;

  const clientJsonSnippet = config
    ? JSON.stringify(
        {
          mcpServers: {
            "pm-workspace": {
              url: endpointUrl,
              headers: {
                Authorization: `Bearer ${config.token}`,
              },
            },
          },
        },
        null,
        2
      )
    : "";

  async function copyText(key: "url" | "token" | "json", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 1800);
    } catch {
      setError("复制失败，请手动选中复制");
    }
  }

  async function handleToggleEnabled() {
    if (!config || updating) return;
    setUpdating(true);
    setError("");
    try {
      const res = await fetch("/api/mcp/inbound", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !config.enabled }),
      });
      const data = (await res.json()) as InboundMcpState & { error?: string };
      if (!res.ok) throw new Error(data.error || "更新状态失败");
      setConfig({ enabled: data.enabled, token: data.token });
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新状态失败");
    } finally {
      setUpdating(false);
    }
  }

  async function handleRotateToken() {
    if (!config || updating) return;
    setUpdating(true);
    setError("");
    try {
      const res = await fetch("/api/mcp/inbound", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rotate" }),
      });
      const data = (await res.json()) as InboundMcpState & { error?: string };
      if (!res.ok) throw new Error(data.error || "重置 Token 失败");
      setConfig({ enabled: data.enabled, token: data.token });
      setShowToken(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "重置 Token 失败");
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div className="rounded-2xl border border-black/[0.08] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-black/[0.08] bg-[#fafafa] text-[#18181b]">
            <Webhook className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[#18181b]">对外 MCP 服务</h3>
              {config && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    config.enabled
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-[#f4f4f5] text-[#71717a]"
                  }`}
                >
                  {config.enabled ? "已开启" : "已关闭"}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#71717a]">
              三方客户端可调用 <code>submit_demand</code> / <code>create_requirement</code> 推送需求，调用 <code>list_demands</code> 查询流转进度。
            </p>
          </div>
        </div>

        {config && (
          <button
            type="button"
            onClick={() => void handleToggleEnabled()}
            disabled={updating}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition disabled:opacity-45 ${
              config.enabled
                ? "border border-black/[0.1] bg-white text-[#18181b] hover:bg-[#f4f4f5]"
                : "bg-[#18181b] text-white hover:bg-[#27272a]"
            }`}
          >
            {updating && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>{config.enabled ? "关闭服务" : "开启服务"}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-4 flex items-center gap-2 text-xs text-[#71717a]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>正在加载对外 MCP 配置...</span>
        </div>
      ) : config ? (
        <div className="mt-4 space-y-3 border-t border-black/[0.06] pt-4">
          {/* Endpoint URL */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-[#71717a]">MCP 接口地址（Streamable HTTP）</span>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-xl border border-black/[0.08] bg-[#fafafa] px-3 py-2 font-mono text-xs text-[#18181b]">
                {endpointUrl}
              </code>
              <button
                type="button"
                onClick={() => void copyText("url", endpointUrl)}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-black/[0.1] bg-white px-2.5 text-xs font-medium text-[#18181b] transition hover:bg-[#f4f4f5]"
              >
                {copiedKey === "url" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedKey === "url" ? "已复制" : "复制"}</span>
              </button>
            </div>
          </div>

          {/* Bearer Token */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-[#71717a]">访问凭证（Bearer Token 或 X-API-Key）</span>
            <div className="flex items-center gap-2">
              <code className="flex-1 truncate rounded-xl border border-black/[0.08] bg-[#fafafa] px-3 py-2 font-mono text-xs text-[#18181b]">
                {showToken ? config.token : maskToken(config.token)}
              </code>
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                title={showToken ? "隐藏 Token" : "显示 Token"}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-black/[0.1] bg-white text-[#52525b] transition hover:bg-[#f4f4f5] hover:text-[#18181b]"
              >
                {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => void copyText("token", config.token)}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-black/[0.1] bg-white px-2.5 text-xs font-medium text-[#18181b] transition hover:bg-[#f4f4f5]"
              >
                {copiedKey === "token" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedKey === "token" ? "已复制" : "复制"}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRotateToken()}
                disabled={updating}
                title="重新生成 Token（旧 Token 将立即失效）"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-black/[0.1] bg-white px-2.5 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5] hover:text-[#18181b] disabled:opacity-45"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${updating ? "animate-spin" : ""}`} />
                <span>重置</span>
              </button>
            </div>
          </div>

          {/* One-click copy client JSON */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[#71717a]">
              复制标准 JSON 配置，可直接粘贴到 Cursor、Claude、Antigravity 等 MCP 客户端。
            </span>
            <button
              type="button"
              onClick={() => void copyText("json", clientJsonSnippet)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#18181b] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#27272a]"
            >
              {copiedKey === "json" ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedKey === "json" ? "已复制配置 JSON" : "复制客户端配置 JSON"}</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
