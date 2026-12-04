import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { getWorkbenchDataDir } from "@/lib/data-dir";

export type LogLevel = "INFO" | "WARN" | "ERROR";

export interface LogContext {
  reqId: string;
  scope: string;
}

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  scope: string;
  reqId?: string;
  message: string;
  meta?: Record<string, unknown>;
}

export const LOG_DIR = getWorkbenchDataDir("logs");
const LOG_FILE_RE = /^app-(\d{4}-\d{2}-\d{2})\.log$/;
const MAX_RETENTION_DAYS = 14;
const SENSITIVE_KEY_RE = /apiKey|appSecret|secret|token|password|authorization/i;

const logContextStorage = new AsyncLocalStorage<LogContext>();
let lastPrunedDate = "";

function formatLocalTimestamp(date = new Date()): string {
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  const tzOffsetMin = -date.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(tzOffsetMin);
  const tz = `${sign}${pad(Math.floor(absMin / 60))}:${pad(absMin % 60)}`;
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}${tz}`
  );
}

function getDateKey(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function sanitizeValue(key: string, value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (SENSITIVE_KEY_RE.test(key)) return "[REDACTED]";
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack?.split("\n").slice(0, 6).join(" | "),
    };
  }
  if (typeof value === "string") {
    if (value.startsWith("data:image/")) {
      return `[dataUrl:${value.length}chars]`;
    }
    return value.length > 500 ? `${value.slice(0, 500)}…(+${value.length - 500}chars)` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 3) return "[Object]";
  if (Array.isArray(value)) {
    const items = value.slice(0, 12).map((item) => sanitizeValue(key, item, depth + 1));
    if (value.length > 12) items.push(`…(+${value.length - 12}items)`);
    return items;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeValue(k, v, depth + 1);
    }
    return out;
  }
  return String(value);
}

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value !== undefined) {
      cleaned[key] = sanitizeValue(key, value);
    }
  }
  return Object.keys(cleaned).length ? cleaned : undefined;
}

async function pruneOldLogs(todayKey: string): Promise<void> {
  if (lastPrunedDate === todayKey) return;
  lastPrunedDate = todayKey;
  try {
    const files = await readdir(LOG_DIR);
    const cutoff = Date.now() - MAX_RETENTION_DAYS * 86_400_000;
    for (const file of files) {
      const m = file.match(LOG_FILE_RE);
      if (!m) continue;
      const ts = Date.parse(`${m[1]}T00:00:00`);
      if (!Number.isNaN(ts) && ts < cutoff) {
        await unlink(join(LOG_DIR, file)).catch(() => {});
      }
    }
  } catch {
    // Ignore log cleanup errors
  }
}

async function writeLogLine(entry: LogEntry): Promise<void> {
  const dateKey = getDateKey();
  const filePath = join(LOG_DIR, `app-${dateKey}.log`);
  const reqPart = entry.reqId ? ` [req:${entry.reqId}]` : "";
  const metaPart = entry.meta ? ` ${JSON.stringify(entry.meta)}` : "";
  const line = `${entry.timestamp} [${entry.level}] [${entry.scope}]${reqPart} ${entry.message}${metaPart}\n`;

  try {
    await mkdir(LOG_DIR, { recursive: true });
    await appendFile(filePath, line, "utf-8");
    void pruneOldLogs(dateKey);
  } catch {
    // Logging must never crash application flows
  }
}

function emit(
  level: LogLevel,
  scope: string,
  message: string,
  metaOrError?: Record<string, unknown> | unknown
): void {
  const ctx = logContextStorage.getStore();
  let meta: Record<string, unknown> | undefined;
  if (metaOrError instanceof Error) {
    meta = { error: metaOrError };
  } else if (metaOrError && typeof metaOrError === "object" && !Array.isArray(metaOrError)) {
    meta = metaOrError as Record<string, unknown>;
  } else if (metaOrError !== undefined) {
    meta = { detail: metaOrError };
  }

  const sanitized = sanitizeMeta(meta);
  const entry: LogEntry = {
    timestamp: formatLocalTimestamp(),
    level,
    scope,
    reqId: ctx?.reqId,
    message,
    meta: sanitized,
  };

  if (level === "ERROR") {
    console.error(`[${entry.scope}]${entry.reqId ? ` [${entry.reqId}]` : ""} ${entry.message}`, sanitized ?? "");
  } else if (level === "WARN") {
    console.warn(`[${entry.scope}]${entry.reqId ? ` [${entry.reqId}]` : ""} ${entry.message}`, sanitized ?? "");
  } else if (process.env.NODE_ENV !== "production") {
    console.info(`[${entry.scope}]${entry.reqId ? ` [${entry.reqId}]` : ""} ${entry.message}`, sanitized ?? "");
  }

  void writeLogLine(entry);
}

export function logInfo(scope: string, message: string, meta?: Record<string, unknown>): void {
  emit("INFO", scope, message, meta);
}

export function logWarn(scope: string, message: string, meta?: Record<string, unknown>): void {
  emit("WARN", scope, message, meta);
}

export function logError(
  scope: string,
  message: string,
  metaOrError?: Record<string, unknown> | unknown
): void {
  emit("ERROR", scope, message, metaOrError);
}

export function getCurrentRequestId(): string | undefined {
  return logContextStorage.getStore()?.reqId;
}

export function withApiLogging<T extends Response>(
  scope: string,
  handler: (req: Request) => Promise<T> | T
): (req: Request) => Promise<Response> {
  return async (req: Request) => {
    const reqId = randomUUID().slice(0, 8);
    const start = Date.now();
    const url = new URL(req.url);

    return logContextStorage.run({ reqId, scope }, async () => {
      try {
        const res = await handler(req);
        const durationMs = Date.now() - start;
        res.headers.set("x-request-id", reqId);

        let errorSnippet: string | undefined;
        if (res.status >= 400 && res.headers.get("content-type")?.includes("application/json")) {
          try {
            const payload = (await res.clone().json()) as { error?: unknown };
            if (typeof payload?.error === "string") {
              errorSnippet = payload.error;
            }
          } catch {
            // Ignore non-JSON body
          }
        }

        const meta: Record<string, unknown> = {
          method: req.method,
          path: url.pathname,
          status: res.status,
          durationMs,
          ...(errorSnippet ? { error: errorSnippet } : {}),
        };

        if (res.status >= 500) {
          logError(scope, `HTTP ${res.status}`, meta);
        } else if (res.status >= 400) {
          logWarn(scope, `HTTP ${res.status}`, meta);
        } else {
          logInfo(scope, `HTTP ${res.status}`, meta);
        }

        return res;
      } catch (err) {
        const durationMs = Date.now() - start;
        logError(scope, "未捕获接口异常", {
          method: req.method,
          path: url.pathname,
          durationMs,
          error: err,
        });
        const res = NextResponse.json(
          { error: err instanceof Error ? err.message : "服务器内部错误", requestId: reqId },
          { status: 500 }
        );
        res.headers.set("x-request-id", reqId);
        return res;
      }
    });
  };
}

export async function listLogDates(): Promise<string[]> {
  try {
    const files = await readdir(LOG_DIR);
    return files
      .map((file) => file.match(LOG_FILE_RE)?.[1])
      .filter((d): d is string => Boolean(d))
      .sort((a, b) => b.localeCompare(a));
  } catch {
    return [];
  }
}

export async function readRecentLogs(options?: {
  date?: string;
  level?: LogLevel;
  scope?: string;
  query?: string;
  limit?: number;
}): Promise<{ date: string; lines: string[]; totalMatched: number }> {
  const dates = await listLogDates();
  const targetDate =
    options?.date && /^\d{4}-\d{2}-\d{2}$/.test(options.date)
      ? options.date
      : dates[0] || getDateKey();

  const filePath = join(LOG_DIR, `app-${targetDate}.log`);
  let raw = "";
  try {
    raw = await readFile(filePath, "utf-8");
  } catch {
    return { date: targetDate, lines: [], totalMatched: 0 };
  }

  let lines = raw.split(/\r?\n/).filter(Boolean);
  if (options?.level) {
    const marker = ` [${options.level}] `;
    lines = lines.filter((line) => line.includes(marker));
  }
  if (options?.scope) {
    const marker = `[${options.scope}]`;
    lines = lines.filter((line) => line.includes(marker));
  }
  if (options?.query?.trim()) {
    const q = options.query.trim().toLowerCase();
    lines = lines.filter((line) => line.toLowerCase().includes(q));
  }

  const limit = Math.min(Math.max(options?.limit ?? 200, 1), 1000);
  const totalMatched = lines.length;
  return {
    date: targetDate,
    lines: lines.slice(-limit).reverse(),
    totalMatched,
  };
}
