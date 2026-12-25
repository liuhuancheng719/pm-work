import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import { buildFlowchartSkillHtml, getLocalMermaidJsContent } from "@/lib/flowchart-renderer";
import { isValidHistoryId } from "@/lib/prd-history";
import { createInitialState, hydrateWorkflowState } from "@/lib/workbench-draft";
import type { RequirementPoolRecord, WorkflowState } from "@/types/workbench";

const FILE_PREVIEW_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MERMAID_ASSET_SRC = 'src="/api/workflow/flowchart?asset=mermaid.js"';
const OPTIONAL_FILES = ["flowchart.mmd", "mermaid.min.js", "flowchart.html", "prototype.html"];

async function ensureStatusDirectory(rootDir: string, statusFolder: "已完结" | "已挂起") {
  const root = path.resolve(rootDir.trim());
  const stat = await fs.stat(root).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
    throw err;
  });
  if (!stat?.isDirectory()) {
    throw new Error("需求本地存放目录不存在或不是有效的文件夹");
  }
  const dir = path.join(root, statusFolder);
  await fs.mkdir(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "EEXIST") throw err;
  });
  if (!(await fs.lstat(dir)).isDirectory()) {
    throw new Error(`「${statusFolder}」必须是实际文件夹`);
  }
  return dir;
}

function sanitizeStorageTitle(rawTitle: string): string {
  return rawTitle
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .replace(/^[. ]+|[. ]+$/g, "")
    .replace(/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?=\.|$)/i, "_$&");
}

export async function storeCompletedRequirement(
  rootDir: string,
  historyId: string,
  prdMarkdown: string,
  title?: string
) {
  if (!isValidHistoryId(historyId)) throw new Error("历史 PRD 编号无效");
  if (!prdMarkdown.trim()) throw new Error("历史 PRD 内容为空");

  const dir = await ensureStatusDirectory(rootDir, "已完结");
  const shortHash = createHash("sha256").update(historyId).digest("hex").slice(0, 12);
  const suffix = `--${shortHash}.md`;
  const legacyFileName = `PRD-${historyId}.md`;
  const safeTitle = sanitizeStorageTitle(title || "") || "未命名需求";
  const fileName = `${safeTitle}${suffix}`;
  const filePath = path.join(dir, fileName);
  const tempPath = path.join(dir, `.pm-work-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(tempPath, prdMarkdown, { encoding: "utf-8", flag: "wx" });
    await fs.rename(tempPath, filePath);

    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || entry.name === fileName) continue;
      if (entry.name.endsWith(suffix) || entry.name === legacyFileName) {
        await fs.unlink(path.join(dir, entry.name)).catch(() => {});
      }
    }
    return { filePath, fileName };
  } finally {
    await fs.rm(tempPath, { force: true });
  }
}

async function readPreviewFile(kind: "flowchart" | "prototype", previewUrl: string) {
  const prefix = `/api/workflow/${kind}?id=`;
  if (!previewUrl.startsWith(prefix)) return "";
  const id = previewUrl.slice(prefix.length);
  if (!FILE_PREVIEW_ID_RE.test(id)) return "";

  // Resolve only preview IDs issued by the app, never raw paths from snapshots.
  return fs.readFile(getWorkbenchDataDir(`${kind}s`, `${id}.html`), "utf-8").catch(
    (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return "";
      throw err;
    }
  );
}

function suspendedMarkdown(title: string, snapshot: WorkflowState) {
  const rounds = snapshot.clarification?.rounds.map((round, index) => {
    const answers = round.map(({ question, answer, skipped }) =>
      `- **${question}**\n\n  ${skipped ? "已跳过" : answer.trim().replace(/\r?\n/g, "\n  ") || "未回答"}`
    );
    return [`### 第 ${index + 1} 轮`, ...answers].join("\n\n");
  }) ?? [];

  return [
    `# ${title.replace(/\s+/g, " ")}`,
    `## 原始需求\n\n${snapshot.requirement.trim() || "暂无"}`,
    `## 补充需求\n\n${snapshot.supplementedRequirement.trim() || "暂无"}`,
    `## 澄清问答记录\n\n${rounds.join("\n\n") || "暂无"}`,
    `## 当前 PRD 草稿\n\n${snapshot.prdMarkdown.trim() || "暂无"}`,
    "",
  ].join("\n\n");
}

export async function storeSuspendedRequirement(rootDir: string, record: RequirementPoolRecord) {
  const dir = await ensureStatusDirectory(rootDir, "已挂起");
  const suffix = `--${createHash("sha256").update(record.id).digest("hex").slice(0, 32)}`;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const existing = entries.find((entry) => entry.isDirectory() && entry.name.endsWith(suffix));
  const safeTitle = sanitizeStorageTitle(record.title);
  const archivePath = path.join(dir, existing?.name ?? `${safeTitle || "未命名需求"}${suffix}`);

  // Format older snapshots with current defaults and export the stored snapshot verbatim.
  const snapshot = hydrateWorkflowState(record.snapshot, {
    ...createInitialState(),
    requirement: record.content ?? "",
  });
  const files = new Map([["需求文档.md", suspendedMarkdown(record.title, snapshot)]]);
  const mermaid = snapshot.flowchartMermaid.trim();
  if (mermaid) files.set("flowchart.mmd", snapshot.flowchartMermaid);
  let flowchartHtml = await readPreviewFile("flowchart", snapshot.flowchartHtmlUrl);
  if (!flowchartHtml && mermaid) {
    flowchartHtml = await buildFlowchartSkillHtml(mermaid, record.title);
  }
  if (flowchartHtml) {
    if (flowchartHtml.includes(MERMAID_ASSET_SRC)) {
      files.set("mermaid.min.js", await getLocalMermaidJsContent());
      flowchartHtml = flowchartHtml.replace(MERMAID_ASSET_SRC, 'src="./mermaid.min.js"');
    }
    files.set("flowchart.html", flowchartHtml);
  }
  const prototypeHtml = snapshot.prototypeHtml.trim()
    ? snapshot.prototypeHtml
    : await readPreviewFile("prototype", snapshot.prototypePreviewUrl);
  if (prototypeHtml) files.set("prototype.html", prototypeHtml);
  files.set("snapshot.json", JSON.stringify(record, null, 2));

  const stagingDir = await fs.mkdtemp(path.join(dir, ".pm-work-"));
  try {
    for (const [name, content] of files) {
      await fs.writeFile(path.join(stagingDir, name), content, "utf-8");
    }
    if (!existing) {
      await fs.rename(stagingDir, archivePath);
      return archivePath;
    }

    for (const name of OPTIONAL_FILES) {
      if (!files.has(name)) {
        await fs.unlink(path.join(archivePath, name)).catch((err: NodeJS.ErrnoException) => {
          if (err.code !== "ENOENT") throw err;
        });
      }
    }
    // Commit the snapshot last. Files added by the user stay in the folder.
    for (const name of files.keys()) {
      await fs.rename(path.join(stagingDir, name), path.join(archivePath, name));
    }
    return archivePath;
  } finally {
    await fs.rm(stagingDir, { recursive: true, force: true });
  }
}
