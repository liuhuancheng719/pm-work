import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import type {
  AvailableMarker,
  PrdHistoryMeta,
  PrdHistoryRecord,
} from "@/types/workbench";

const HISTORY_DIR = getWorkbenchDataDir("prd-history");
const INDEX_FILE = path.join(HISTORY_DIR, "index.json");
const VALID_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

async function ensureHistoryDir(): Promise<void> {
  await fs.mkdir(HISTORY_DIR, { recursive: true });
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await ensureHistoryDir();
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 8)}.tmp`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(data, null, 2), "utf-8");
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    throw err;
  }
}

export function isValidHistoryId(id: unknown): id is string {
  return typeof id === "string" && VALID_ID_RE.test(id);
}

function recordFilePath(id: string): string {
  return path.join(HISTORY_DIR, `${id}.json`);
}

function sanitizeMarkers(value: unknown): AvailableMarker[] {
  if (!Array.isArray(value)) return [];
  const result: AvailableMarker[] = [];
  for (const item of value.slice(0, 20)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.id !== "string" || typeof raw.label !== "string") continue;
    const marker: AvailableMarker = {
      id: raw.id.slice(0, 80),
      label: raw.label.slice(0, 120),
    };
    if (typeof raw.src === "string" && raw.src.trim()) {
      marker.src = raw.src;
    }
    if (typeof raw.isFlowchart === "boolean") {
      marker.isFlowchart = raw.isFlowchart;
    }
    result.push(marker);
  }
  return result;
}

function normalizeMeta(value: unknown): PrdHistoryMeta | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    !isValidHistoryId(raw.id) ||
    typeof raw.title !== "string" ||
    typeof raw.createdAt !== "string" ||
    typeof raw.updatedAt !== "string"
  ) {
    return null;
  }
  return {
    id: raw.id,
    title: raw.title,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    ...(typeof raw.completed === "boolean" ? { completed: raw.completed } : {}),
  };
}

export async function listPrdHistory(strict = false): Promise<PrdHistoryMeta[]> {
  await ensureHistoryDir();
  try {
    const raw = await fs.readFile(INDEX_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("历史 PRD 索引格式无效");
    return parsed
      .map(normalizeMeta)
      .filter((item): item is PrdHistoryMeta => item !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    if (strict && (err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return [];
  }
}

export async function getPrdHistoryRecord(
  id: string
): Promise<PrdHistoryRecord | null> {
  if (!isValidHistoryId(id)) return null;
  try {
    const raw = await fs.readFile(recordFilePath(id), "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Record<string, unknown>;
    const meta = normalizeMeta(obj);
    if (!meta || typeof obj.prdMarkdown !== "string") return null;
    return {
      ...meta,
      prdMarkdown: obj.prdMarkdown,
      markers: sanitizeMarkers(obj.markers),
    };
  } catch {
    return null;
  }
}

type PrdHistoryUpsert = {
  id?: string;
  title: string;
  prdMarkdown: string;
  markers?: AvailableMarker[];
  completed?: boolean;
};

let historyWrites = Promise.resolve();

export function upsertPrdHistoryRecord(input: PrdHistoryUpsert) {
  const write = historyWrites.then(() => writePrdHistoryRecord(input));
  historyWrites = write.then(() => {}, () => {});
  return write;
}

async function writePrdHistoryRecord(input: PrdHistoryUpsert): Promise<{
  meta: PrdHistoryMeta;
  isNew: boolean;
}> {
  await ensureHistoryDir();
  const now = new Date().toISOString();
  const index = await listPrdHistory();

  const requestedId = isValidHistoryId(input.id) ? input.id : null;
  const existing = requestedId
    ? index.find((item) => item.id === requestedId)
    : undefined;
  const id = existing
    ? existing.id
    : `prd_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const isNew = !existing;

  const cleanTitle = input.title.trim().slice(0, 120) || "未命名需求";
  const completed = input.completed ?? existing?.completed;
  const meta: PrdHistoryMeta = {
    id,
    title: cleanTitle,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    ...(completed === undefined ? {} : { completed }),
  };
  const record: PrdHistoryRecord = {
    ...meta,
    prdMarkdown: input.prdMarkdown,
    markers: sanitizeMarkers(input.markers),
  };

  await writeJsonAtomic(recordFilePath(id), record);

  const nextIndex = [
    meta,
    ...index.filter((item) => item.id !== id),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  await writeJsonAtomic(INDEX_FILE, nextIndex);

  return { meta, isNew };
}

export async function deletePrdHistoryRecord(id: string): Promise<boolean> {
  if (!isValidHistoryId(id)) return false;
  await ensureHistoryDir();
  const index = await listPrdHistory();
  const existed = index.some((item) => item.id === id);
  const nextIndex = index.filter((item) => item.id !== id);
  if (existed) {
    await writeJsonAtomic(INDEX_FILE, nextIndex);
  }
  await fs.unlink(recordFilePath(id)).catch(() => {});
  return existed;
}
