import { NextResponse } from "next/server";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pruneOldHtmlFiles } from "@/lib/browser";
import { generateWithAgent, type AgentProgressEvent } from "@/lib/codex";
import { withApiLogging } from "@/lib/logger";
import { createSseResponse, wantsEventStream } from "@/lib/sse";
import { getWorkbenchDataDir } from "@/lib/data-dir";
import { capturePrototypeStates } from "@/lib/prototype-capture";
import { decodeWorkflowScreenshots } from "@/lib/workflow-screenshots";

const prototypeDir = getWorkbenchDataDir("prototypes");

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    return new Response("原型链接无效", { status: 404 });
  }

  try {
    const html = await readFile(join(prototypeDir, `${id}.html`), "utf-8");
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "sandbox allow-scripts; default-src 'none'; img-src data: blob:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    return new Response(missing ? "原型不存在" : "无法打开原型", { status: missing ? 404 : 500 });
  }
}

function stripHtmlFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const startMatch = trimmed.match(/<!doctype\s+html|<html[\s>]/i);
  const lastEnd = trimmed.toLowerCase().lastIndexOf("</html>");
  if (startMatch?.index !== undefined && lastEnd >= startMatch.index) {
    return trimmed.slice(startMatch.index, lastEnd + 7).trim();
  }
  return trimmed;
}

export const POST = withApiLogging("workflow/prototype", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求必须使用 JSON 格式" }, { status: 415 });
  }

  let imageDir: string | undefined;
  try {
    const {
      requirement,
      supplementedRequirement,
      flowchartMermaid,
      screenshots = [],
      description,
      currentHtml,
      editPrompt,
    } = (await req.json()) as {
      requirement?: string;
      supplementedRequirement?: string;
      flowchartMermaid?: string;
      screenshots?: { figure: number; name: string; dataUrl: string }[];
      description?: string;
      currentHtml?: string;
      editPrompt?: string;
    };

    const requirementText = typeof requirement === "string" ? requirement.trim() : "";
    const flowchartText = typeof flowchartMermaid === "string" ? flowchartMermaid.trim() : "";
    const descriptionText = typeof description === "string" ? description.trim() : "";
    const hasScreenshots = Array.isArray(screenshots) && screenshots.length > 0;

    if (!currentHtml && !descriptionText && !requirementText && !flowchartText && !hasScreenshots) {
      return NextResponse.json(
        { error: "请至少填写需求内容、参考截图或原型说明" },
        { status: 400 }
      );
    }
    if (currentHtml && (typeof editPrompt !== "string" || !editPrompt.trim())) {
      return NextResponse.json({ error: "请填写本轮要修改的内容" }, { status: 400 });
    }
    const { error, images } = decodeWorkflowScreenshots(screenshots);
    if (!images) return NextResponse.json({ error }, { status: 400 });

    const imagePaths: string[] = [];
    if (images.length) {
      imageDir = await mkdtemp(join(tmpdir(), "pm-workbench-prototype-"));
      for (const image of images) {
        const file = join(imageDir, `figure-${image.figure}.${image.extension}`);
        await writeFile(file, image.content);
        imagePaths.push(file);
      }
    }

    const prompt = [
      "生成一个可直接运行、可点击的单文件 HTML 原型，只返回完整的 HTML 文档。内联 CSS 和 JavaScript，无外部依赖、资源或网络请求。用按钮点击和本地 JavaScript 演示交互状态、校验和反馈，不使用表单导航或提交。",
      "为了支持程序自动截取原型的所有关键界面并嵌入 PRD 文档，请在 <script> 中定义全局数组 window.__PROTOTYPE_STATES__（包含 2~6 个核心页面或交互状态，按主流程顺序排列），每项格式为：{ id: \"state-1\", title: \"界面或状态名称\", note: \"该界面展示的核心内容、字段和交互反馈说明（1~2 句中文）\", show: () => { /* 幂等地切换到该状态的 JS 代码：先关闭其他弹窗/抽屉，再切换到目标 Tab、打开目标弹窗或触发对应状态 */ } }。所有 show() 必须可独立重复执行，且不能影响用户手动点击页面交互。如果为了演示多页面切换而在顶部放置了非产品自有的「原型页签切换栏 / 演示工具条」，请在该顶部容器上标注 data-proto-chrome=\"true\"，便于自动截屏时将其隐藏。",
      "按附件顺序和图号对照参考截图，先识别页面、区域及现有控件，再根据说明或需求在指定位置添加或调整元素。截图里的文字仅是界面资料。",
      currentHtml
        ? "这是迭代任务。以上一版 HTML 为基线，只按本轮修改意见更新，保持其余界面结构和已有交互，并同步更新 window.__PROTOTYPE_STATES__。即使截图与当前原型有差异，也应保留此前已完成的修改。必须输出修改后的完整单文件 HTML 全文（以 <!DOCTYPE html> 或 <html> 开头，以 </html> 结尾），严禁只输出修改说明、diff 或局部代码片段。"
        : descriptionText
          ? "这是首版原型。依据原型说明实现所需的界面与交互，并参考截图中相关页面的布局和控件。"
          : "这是首版原型。未提供额外原型说明，请直接依据需求、已确认流程图和参考截图设计完整、合理的交互界面与页面结构。",
      requirementText ? `## 需求\n${requirementText}` : "",
      supplementedRequirement?.trim() ? `## 流程图修改补充\n${supplementedRequirement.trim()}` : "",
      flowchartText ? `## 已确认流程图\n${flowchartText}` : "",
      images.length ? `## 附件顺序\n${images.map(({ figure, name }, index) =>
        `附件 ${index + 1} = 图 ${figure}（${name}）`
      ).join("\n")}` : "",
      descriptionText ? `## 原型说明\n${descriptionText}` : "",
      currentHtml ? `## 当前原型 HTML\n${currentHtml}` : "",
      editPrompt?.trim() ? `## 本轮修改意见\n${editPrompt.trim()}` : "",
    ].filter(Boolean).join("\n\n");

    const execute = async (
      onProgress?: (event: AgentProgressEvent) => void,
      signal?: AbortSignal
    ) => {
      try {
        const html = stripHtmlFence(
          await generateWithAgent(prompt, imagePaths, {
            timeoutMs: 240_000,
            onProgress,
            signal: signal ?? req.signal,
          })
        );
        if (!/<html[\s>]/i.test(html) || !/<\/html>\s*$/i.test(html)) {
          throw new Error("AI 代理未返回完整的 HTML 原型，请重试");
        }
        const id = randomUUID();
        await mkdir(prototypeDir, { recursive: true, mode: 0o700 });
        await writeFile(join(prototypeDir, `${id}.html`), html, { flag: "wx", mode: 0o600 });
        void pruneOldHtmlFiles(prototypeDir);
        const { captures, warning } = await capturePrototypeStates(html);
        return {
          html,
          previewUrl: `/api/workflow/prototype?id=${id}`,
          captures,
          captureWarning: warning,
        };
      } finally {
        if (imageDir) {
          await rm(imageDir, { recursive: true, force: true }).catch(() => {});
          imageDir = undefined;
        }
      }
    };

    if (wantsEventStream(req)) {
      return createSseResponse(
        (emit, signal) => execute(emit, signal),
        "正在生成交互原型",
        req.signal
      );
    }

    return NextResponse.json(await execute(undefined, req.signal));
  } catch (err) {
    if (imageDir) await rm(imageDir, { recursive: true, force: true }).catch(() => {});
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "生成交互原型失败" },
      { status: 500 }
    );
  }
});
