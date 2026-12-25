import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Atomically write JSON data to disk via a sibling temp file + rename.
 */
export async function writeJsonAtomic(
  filePath: string,
  data: unknown,
  pretty = true
): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  const payload =
    typeof data === "string"
      ? data
      : pretty
        ? JSON.stringify(data, null, 2)
        : JSON.stringify(data);
  try {
    await fs.writeFile(tempPath, payload, "utf-8");
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    throw err;
  }
}

type QueueRegistry = Record<string, Promise<void>>;

const globalWithQueues = globalThis as typeof globalThis & {
  __pmWorkSerialQueues?: QueueRegistry;
};

/**
 * Create a process-wide serial async queue shared across all Next.js route bundles.
 */
export function createGlobalSerialQueue(key: string) {
  return function serialize<T>(work: () => Promise<T>): Promise<T> {
    const registry =
      globalWithQueues.__pmWorkSerialQueues ??
      (globalWithQueues.__pmWorkSerialQueues = {});
    const prev = registry[key] ?? Promise.resolve();
    const next = prev.then(work);
    registry[key] = next.then(
      () => {},
      () => {}
    );
    return next;
  };
}
