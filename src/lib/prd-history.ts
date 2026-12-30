import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import { createGlobalSerialQueue, writeJsonAtomic } from "@/lib/json-store";
import type {
  AvailableMarker,
  PrdHistoryMeta,
  PrdHistoryRecord,
  WorkflowState,
  WorkflowStep,
} from "@/types/workbench";

const HISTORY_DIR = getWorkbenchDataDir("prd-history");
const INDEX_FILE = path.join(HISTORY_DIR, "index.json");
const VALID_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

async function ensureHistoryDir(): Promise<void> {
  await fs.mkdir(HISTORY_DIR, { recursive: true });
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
  for (const item of value.slice(0, 50)) {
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

const IMAGE_MARKER_RE = /\{\{\s*IMAGE\s*:\s*([^\s{}]+)\s*\}\}/g;

function extractReferencedMarkerIds(markdown: string): Set<string> {
  const ids = new Set<string>();
  for (const match of markdown.matchAll(IMAGE_MARKER_RE)) {
    const id = match[1]?.trim();
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * 更新历史记录时保护已有配图：
 * 只要正文仍引用某个 {{IMAGE:id}}，且本次提交的 markers 缺失该 id 或缺少 src，
 * 自动从旧记录中保留原图，避免草稿降级/旧记录重新载入时把历史配图误清空。
 */
function mergePreservedMarkers(
  existingMarkers: AvailableMarker[] | undefined,
  incomingMarkers: AvailableMarker[],
  prdMarkdown: string
): AvailableMarker[] {
  if (!existingMarkers || existingMarkers.length === 0) {
    return incomingMarkers;
  }
  const existingById = new Map(existingMarkers.map((m) => [m.id, m]));
  const referencedIds = extractReferencedMarkerIds(prdMarkdown);

  const merged = incomingMarkers.map((marker) => {
    if (marker.src) return marker;
    const prev = existingById.get(marker.id);
    if (prev?.src) {
      return {
        ...prev,
        ...marker,
        src: prev.src,
      };
    }
    return marker;
  });

  const presentIds = new Set(merged.map((m) => m.id));
  for (const prev of existingMarkers) {
    if (!presentIds.has(prev.id) && referencedIds.has(prev.id)) {
      merged.push(prev);
      presentIds.add(prev.id);
    }
  }
  return merged.slice(0, 50);
}

function isWorkflowStep(v: unknown): v is WorkflowStep {
  return v === 1 || v === 2 || v === 3 || v === 4;
}

function normalizeUnlockedSteps(value: unknown): WorkflowStep[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const set = new Set<WorkflowStep>([1, 4]);
  for (const item of value) {
    if (isWorkflowStep(item)) set.add(item);
  }
  return Array.from(set).sort((a, b) => a - b);
}

function getHistorySortTime(meta: PrdHistoryMeta): string {
  return meta.completedAt || meta.updatedAt;
}

export function sortPrdHistoryItems(items: PrdHistoryMeta[]): PrdHistoryMeta[] {
  return [...items].sort((a, b) =>
    getHistorySortTime(b).localeCompare(getHistorySortTime(a))
  );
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
  const hasSnapshot =
    typeof raw.hasSnapshot === "boolean"
      ? raw.hasSnapshot
      : Boolean(raw.snapshot && typeof raw.snapshot === "object" && !Array.isArray(raw.snapshot));
  const intakeTicketId =
    typeof raw.intakeTicketId === "string" && raw.intakeTicketId.trim()
      ? raw.intakeTicketId.trim().slice(0, 80)
      : undefined;
  const completedAt =
    typeof raw.completedAt === "string" && raw.completedAt.trim()
      ? raw.completedAt.trim()
      : undefined;
  return {
    id: raw.id,
    title: raw.title,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    ...(completedAt ? { completedAt } : {}),
    ...(typeof raw.completed === "boolean" ? { completed: raw.completed } : {}),
    ...(hasSnapshot ? { hasSnapshot: true } : {}),
    ...(intakeTicketId ? { intakeTicketId } : {}),
  };
}

export async function listPrdHistory(strict = false): Promise<PrdHistoryMeta[]> {
  await ensureHistoryDir();
  try {
    const raw = await fs.readFile(INDEX_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("历史 PRD 索引格式无效");
    return sortPrdHistoryItems(
      parsed
        .map(normalizeMeta)
        .filter((item): item is PrdHistoryMeta => item !== null)
    );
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
    const snapshot =
      obj.snapshot && typeof obj.snapshot === "object" && !Array.isArray(obj.snapshot)
        ? (obj.snapshot as WorkflowState)
        : null;
    const unlockedSteps = normalizeUnlockedSteps(obj.unlockedSteps);
    return {
      ...meta,
      ...(snapshot ? { hasSnapshot: true } : {}),
      prdMarkdown: obj.prdMarkdown,
      markers: sanitizeMarkers(obj.markers),
      ...(snapshot ? { snapshot } : {}),
      ...(unlockedSteps ? { unlockedSteps } : {}),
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
  snapshot?: WorkflowState | null;
  unlockedSteps?: WorkflowStep[];
  intakeTicketId?: string;
};

const serializeHistoryWrite = createGlobalSerialQueue("prd-history");

export function upsertPrdHistoryRecord(input: PrdHistoryUpsert) {
  return serializeHistoryWrite(() => writePrdHistoryRecord(input));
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
  const existingRecord = existing ? await getPrdHistoryRecord(existing.id) : null;
  const id = existing
    ? existing.id
    : `prd_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const isNew = !existing;

  const cleanTitle = input.title.trim().slice(0, 120) || "未命名需求";
  const completed = input.completed ?? existing?.completed;
  const completedAt =
    completed === true
      ? existing?.completedAt ?? (existing?.completed ? existing.updatedAt : now)
      : existing?.completedAt;
  const baseSnapshot =
    input.snapshot !== undefined ? input.snapshot : (existingRecord?.snapshot ?? null);
  const intakeTicketId =
    (
      input.intakeTicketId ||
      baseSnapshot?.intakeTicketId ||
      existing?.intakeTicketId ||
      ""
    )
      .trim()
      .slice(0, 80) || undefined;
  const mergedSnapshot: WorkflowState | null = baseSnapshot
    ? {
        ...baseSnapshot,
        historyId: id,
        title: cleanTitle,
        prdMarkdown: input.prdMarkdown,
        ...(intakeTicketId ? { intakeTicketId } : {}),
      }
    : null;
  const unlockedSteps =
    normalizeUnlockedSteps(input.unlockedSteps) ?? existingRecord?.unlockedSteps;

  const contentUnchanged =
    !isNew &&
    existing &&
    input.completed === undefined &&
    input.snapshot === undefined &&
    cleanTitle === existing.title &&
    input.prdMarkdown === existingRecord?.prdMarkdown;

  const meta: PrdHistoryMeta = {
    id,
    title: cleanTitle,
    createdAt: existing?.createdAt ?? now,
    updatedAt: contentUnchanged ? existing.updatedAt : now,
    ...(completedAt ? { completedAt } : {}),
    ...(completed === undefined ? {} : { completed }),
    ...(mergedSnapshot ? { hasSnapshot: true } : {}),
    ...(intakeTicketId ? { intakeTicketId } : {}),
  };
  const mergedMarkers = mergePreservedMarkers(
    existingRecord?.markers,
    sanitizeMarkers(input.markers),
    input.prdMarkdown
  );
  const record: PrdHistoryRecord = {
    ...meta,
    prdMarkdown: input.prdMarkdown,
    markers: mergedMarkers,
    ...(mergedSnapshot ? { snapshot: mergedSnapshot } : {}),
    ...(unlockedSteps ? { unlockedSteps } : {}),
  };

  await writeJsonAtomic(recordFilePath(id), record);

  const nextIndex = sortPrdHistoryItems([
    meta,
    ...index.filter((item) => item.id !== id),
  ]);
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
