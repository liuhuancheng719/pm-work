import path from "node:path";

export function getWorkbenchDataDir(...subpaths: string[]): string {
  const baseDir =
    process.env.WORKBENCH_DATA_DIR?.trim() ||
    path.join(process.cwd(), ".workbench-data");
  return subpaths.length > 0 ? path.join(baseDir, ...subpaths) : baseDir;
}
