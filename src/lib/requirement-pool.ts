import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import { logWarn } from "@/lib/logger";
import { storeSuspendedRequirement } from "@/lib/requirement-storage";
import { readConfig } from "@/lib/storage";
import type {
  RequirementPoolMeta,
  RequirementPoolRecord,
  RequirementPoolSource,
  RequirementPoolStatus,
  RequirementStorageSyncResult,
  WorkflowState,
  WorkflowStep,
} from "@/types/workbench";

const POOL_DIR = getWorkbenchDataDir("requirement-pool");
const INDEX_FILE = path.join(POOL_DIR, "index.json");
const VALID_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

async function ensurePoolDir(): Promise<void> {
  await fs.mkdir(POOL_DIR, { recursive: true });
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await ensurePoolDir();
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

export function isValidPoolId(id: unknown): id is string {
  return typeof id === "string" && VALID_ID_RE.test(id);
}

function recordFilePath(id: string): string {
  return path.join(POOL_DIR, `${id}.json`);
}

function isWorkflowStep(v: unknown): v is WorkflowStep {
  return v === 1 || v === 2 || v === 3 || v === 4;
}

function normalizeUnlockedSteps(value: unknown, currentStep?: WorkflowStep): WorkflowStep[] {
  const set = new Set<WorkflowStep>([1]);
  if (currentStep) set.add(currentStep);
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isWorkflowStep(item)) set.add(item);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

function buildContentPreview(content: string): string {
  const normalized = content.replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  return normalized.length > 120 ? `${normalized.slice(0, 120)}…` : normalized;
}

function normalizeSource(value: unknown): RequirementPoolSource | undefined {
  return value === "mcp" || value === "manual" ? value : undefined;
}

function normalizeMeta(value: unknown): RequirementPoolMeta | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (
    !isValidPoolId(raw.id) ||
    typeof raw.title !== "string" ||
    (raw.status !== "pending" && raw.status !== "suspended") ||
    typeof raw.createdAt !== "string" ||
    typeof raw.updatedAt !== "string"
  ) {
    return null;
  }
  const meta: RequirementPoolMeta = {
    id: raw.id,
    title: raw.title,
    status: raw.status,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
  if (isWorkflowStep(raw.currentStep)) {
    meta.currentStep = raw.currentStep;
  }
  if (typeof raw.contentPreview === "string" && raw.contentPreview.trim()) {
    meta.contentPreview = raw.contentPreview.trim().slice(0, 140);
  }
  const source = normalizeSource(raw.source);
  if (source) {
    meta.source = source;
  }
  return meta;
}

export async function listRequirementPool(strict = false): Promise<RequirementPoolMeta[]> {
  await ensurePoolDir();
  try {
    const raw = await fs.readFile(INDEX_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("需求池索引格式无效");
    return parsed
      .map(normalizeMeta)
      .filter((item): item is RequirementPoolMeta => item !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    if (strict && (err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    return [];
  }
}

export async function getRequirementPoolRecord(
  id: string
): Promise<RequirementPoolRecord | null> {
  if (!isValidPoolId(id)) return null;
  try {
    const raw = await fs.readFile(recordFilePath(id), "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Record<string, unknown>;
    const meta = normalizeMeta(obj);
    if (!meta) return null;
    const snapshot =
      obj.snapshot && typeof obj.snapshot === "object" && !Array.isArray(obj.snapshot)
        ? (obj.snapshot as WorkflowState)
        : null;
    const content = typeof obj.content === "string" ? obj.content : undefined;
    return {
      ...meta,
      ...(content ? { content } : {}),
      snapshot,
      unlockedSteps: normalizeUnlockedSteps(obj.unlockedSteps, meta.currentStep),
    };
  } catch {
    return null;
  }
}

// Record and index changes must commit together with respect to other local writers.
const poolRuntime = globalThis as typeof globalThis & { requirementPoolWrites?: Promise<void> };
function serializePoolWrite<T>(write: () => Promise<T>) {
  const result = (poolRuntime.requirementPoolWrites ?? Promise.resolve()).then(write);
  poolRuntime.requirementPoolWrites = result.then(() => {}, () => {});
  return result;
}

export function syncSuspendedRequirements(rootDir: string) {
  return serializePoolWrite(async () => {
    const result: Pick<RequirementStorageSyncResult, "suspended" | "failures"> = {
      suspended: 0,
      failures: [],
    };
    for (const item of await listRequirementPool(true)) {
      if (item.status !== "suspended") continue;
      try {
        const record = await getRequirementPoolRecord(item.id);
        if (!record || record.id !== item.id || record.status !== "suspended") {
          throw new Error("无法读取已挂起需求");
        }
        await storeSuspendedRequirement(rootDir, record);
        result.suspended++;
      } catch (err) {
        result.failures.push({
          id: item.id,
          title: item.title,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return result;
  });
}

type PoolUpsert = {
  intakeCreateId?: string;
  id?: string;
  title: string;
  content?: string;
  source?: RequirementPoolSource;
  status: RequirementPoolStatus;
  snapshot?: WorkflowState | null;
  unlockedSteps?: WorkflowStep[];
};

export function upsertRequirementPoolRecord(input: PoolUpsert) {
  return serializePoolWrite(() => writePoolRecord(input));
}

async function writePoolRecord(input: PoolUpsert): Promise<{
  meta: RequirementPoolMeta;
  isNew: boolean;
  archivePath?: string;
  archiveWarning?: string;
}> {
  await ensurePoolDir();
  const now = new Date().toISOString();
  const index = await listRequirementPool();

  const requestedId = isValidPoolId(input.id) ? input.id : null;
  const existing = requestedId
    ? index.find((item) => item.id === requestedId)
    : undefined;
  const createId = isValidPoolId(input.intakeCreateId) ? input.intakeCreateId : undefined;
  const id = existing?.id ?? createId ?? `pool_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const isNew = !existing;

  const cleanTitle = input.title.trim().slice(0, 120) || "未命名需求";
  const cleanContent =
    typeof input.content === "string" ? input.content.trim().slice(0, 20_000) : "";
  const contentPreview = cleanContent
    ? buildContentPreview(cleanContent)
    : existing?.contentPreview || "";
  const source = input.source ?? existing?.source;
  const snapshot = input.snapshot ?? null;
  const currentStep =
    snapshot && isWorkflowStep(snapshot.currentStep) ? snapshot.currentStep : undefined;
  const unlockedSteps = normalizeUnlockedSteps(input.unlockedSteps, currentStep);

  const record: RequirementPoolRecord = {
    id,
    title: cleanTitle,
    status: input.status,
    ...(currentStep ? { currentStep } : {}),
    ...(cleanContent ? { content: cleanContent } : {}),
    ...(contentPreview ? { contentPreview } : {}),
    ...(source ? { source } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    snapshot: snapshot ? { ...snapshot, poolId: id } : null,
    unlockedSteps,
  };

  await writeJsonAtomic(recordFilePath(id), record);

  const meta: RequirementPoolMeta = {
    id: record.id,
    title: record.title,
    status: record.status,
    ...(record.currentStep ? { currentStep: record.currentStep } : {}),
    ...(record.contentPreview ? { contentPreview: record.contentPreview } : {}),
    ...(record.source ? { source: record.source } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
  const nextIndex = [
    meta,
    ...index.filter((item) => item.id !== id),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  await writeJsonAtomic(INDEX_FILE, nextIndex);

  if (record.status === "suspended" && record.snapshot) {
    try {
      const { requirementStorageDir } = await readConfig();
      if (requirementStorageDir) {
        const archivePath = await storeSuspendedRequirement(requirementStorageDir, record);
        return { meta, isNew, archivePath };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "请检查目录是否可写";
      const archiveWarning = `本地归档失败（已挂起）：${message}`;
      logWarn("pool", archiveWarning, { poolId: record.id });
      return { meta, isNew, archiveWarning };
    }
  }
  return { meta, isNew };
}

export function deleteRequirementPoolRecord(id: string): Promise<boolean> {
  return serializePoolWrite(() => deletePoolRecord(id));
}

async function deletePoolRecord(id: string): Promise<boolean> {
  if (!isValidPoolId(id)) return false;
  await ensurePoolDir();
  const index = await listRequirementPool();
  const existed = index.some((item) => item.id === id);
  const nextIndex = index.filter((item) => item.id !== id);
  if (existed) {
    await writeJsonAtomic(INDEX_FILE, nextIndex);
  }
  await fs.unlink(recordFilePath(id)).catch(() => {});
  return existed;
}
