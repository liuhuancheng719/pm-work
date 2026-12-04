import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import type {
  RequirementPoolMeta,
  RequirementPoolRecord,
  RequirementPoolStatus,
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
  return meta;
}

export async function listRequirementPool(): Promise<RequirementPoolMeta[]> {
  await ensurePoolDir();
  try {
    const raw = await fs.readFile(INDEX_FILE, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeMeta)
      .filter((item): item is RequirementPoolMeta => item !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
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
    return {
      ...meta,
      snapshot,
      unlockedSteps: normalizeUnlockedSteps(obj.unlockedSteps, meta.currentStep),
    };
  } catch {
    return null;
  }
}

export async function upsertRequirementPoolRecord(input: {
  id?: string;
  title: string;
  status: RequirementPoolStatus;
  snapshot?: WorkflowState | null;
  unlockedSteps?: WorkflowStep[];
}): Promise<{ meta: RequirementPoolMeta; isNew: boolean }> {
  await ensurePoolDir();
  const now = new Date().toISOString();
  const index = await listRequirementPool();

  const requestedId = isValidPoolId(input.id) ? input.id : null;
  const existing = requestedId
    ? index.find((item) => item.id === requestedId)
    : undefined;
  const id = existing
    ? existing.id
    : `pool_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const isNew = !existing;

  const cleanTitle = input.title.trim().slice(0, 120) || "未命名需求";
  const snapshot = input.status === "suspended" && input.snapshot ? input.snapshot : null;
  const currentStep =
    snapshot && isWorkflowStep(snapshot.currentStep) ? snapshot.currentStep : undefined;
  const unlockedSteps = normalizeUnlockedSteps(input.unlockedSteps, currentStep);

  const record: RequirementPoolRecord = {
    id,
    title: cleanTitle,
    status: input.status,
    ...(currentStep ? { currentStep } : {}),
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
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
  const nextIndex = [
    meta,
    ...index.filter((item) => item.id !== id),
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  await writeJsonAtomic(INDEX_FILE, nextIndex);

  return { meta, isNew };
}

export async function deleteRequirementPoolRecord(id: string): Promise<boolean> {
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
