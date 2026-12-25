import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { findBrowserExecutable } from "@/lib/browser";
import { logWarn } from "@/lib/logger";

const LOCAL_MERMAID_JS_PATH = join(
  process.cwd(),
  "node_modules",
  "mermaid",
  "dist",
  "mermaid.min.js"
);

const SKILL_GUIDANCE = `## Mermaid Flowchart Renderer 语法规范
- 图表方向：flowchart TD / TB / LR
- 节点形状：矩形 A["文字"]、圆角矩形 A("文字")、菱形 A{"文字"}、数据库 A[("文字")]
- 连接线：--> 实线箭头、-.-> 虚线箭头、==> 粗线箭头、-->|标签文字|
- 子图：subgraph 模块名 ... end
- 样式：可用 classDef / style 区分关键节点（如开始、判断、异常、完成）
- 注意事项：节点 ID 仅使用英文字母与数字；中文标签与含括号/符号的文案一律用双引号包裹（例如 A["提交审核（含附件）"]），避免语法解析失败。`;

const SKILL_TEMPLATE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{{TITLE}}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; margin: 0; padding: 20px; background: #f5f5f5; }
    .container { max-width: 1200px; margin: 0 auto; background: white; padding: 30px; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
    h1 { text-align: center; color: #333; margin-bottom: 30px; }
    .mermaid { display: flex; justify-content: center; margin: 20px 0; }
    .button-group { text-align: center; margin-top: 30px; }
    button { background: #4CAF50; color: white; border: none; padding: 12px 24px; font-size: 16px; border-radius: 4px; cursor: pointer; margin: 0 10px; }
    button:hover { background: #45a049; }
  </style>
</head>
<body>
  <div class="container">
    <h1>{{TITLE}}</h1>
    <div class="mermaid">
{{MERMAID_CODE}}
    </div>
    <div class="button-group">
      <button onclick="exportPNG()">导出 PNG</button>
    </div>
  </div>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"></script>
  <script>
    mermaid.initialize({ startOnLoad: true, theme: 'default', flowchart: { useMaxWidth: true, htmlLabels: true } });
    function exportPNG() {
      const svg = document.querySelector('.mermaid svg');
      if (!svg) { alert('图表尚未渲染完成'); return; }
      const svgData = new XMLSerializer().serializeToString(svg);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const img = new Image();
      const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      img.onload = function() {
        canvas.width = img.width * 2;
        canvas.height = img.height * 2;
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function(blob) {
          const link = document.createElement('a');
          link.download = '{{TITLE}}.png';
          link.href = URL.createObjectURL(blob);
          link.click();
          URL.revokeObjectURL(link.href);
          URL.revokeObjectURL(url);
        }, 'image/png');
      };
      img.src = url;
    }
  </script>
</body>
</html>`;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

let cachedMermaidScript: string | null = null;

export async function getLocalMermaidJsContent(): Promise<string> {
  if (cachedMermaidScript !== null) {
    return cachedMermaidScript;
  }
  cachedMermaidScript = await readFile(LOCAL_MERMAID_JS_PATH, "utf-8");
  return cachedMermaidScript;
}

export async function getFlowchartSkillGuidance(): Promise<string> {
  return SKILL_GUIDANCE;
}

export async function buildFlowchartSkillHtml(
  mermaidCode: string,
  title: string
): Promise<string> {
  const rawTitle = title.trim() || "业务流程图";
  const safeTitle = escapeHtml(rawTitle);
  const safeDownloadTitle = rawTitle.replace(/[\\'"`\r\n/<>:|?*]/g, "_");
  const safeCode = escapeHtml(mermaidCode.trim());
  const localScriptSrc = "/api/workflow/flowchart?asset=mermaid.js";

  return SKILL_TEMPLATE
    .replace("{{TITLE}}.png", `${safeDownloadTitle}.png`)
    .replaceAll("{{TITLE}}", safeTitle)
    .replaceAll("{{MERMAID_CODE}}", safeCode)
    .replace(
      /https:\/\/cdn\.jsdelivr\.net\/npm\/mermaid@[^"']+\/dist\/mermaid\.min\.js/i,
      localScriptSrc
    );
}

export async function renderFlowchartImageWithSkill(
  mermaidCode: string,
  title: string
): Promise<{ html: string; imageDataUrl?: string; warning?: string }> {
  const html = await buildFlowchartSkillHtml(mermaidCode, title);
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    return {
      html,
      warning: "未检测到本机 Chrome/Edge 浏览器，已回退为前端浏览器渲染流程图",
    };
  }
  if (!existsSync(LOCAL_MERMAID_JS_PATH)) {
    return {
      html,
      warning: "未找到本地 mermaid.min.js，已回退为前端浏览器渲染流程图",
    };
  }

  let acquired = false;
  let context: import("playwright-core").BrowserContext | undefined;
  try {
    const { acquirePooledBrowser, releasePooledBrowser } = await import("@/lib/browser");
    const [browser, mermaidScript] = await Promise.all([
      acquirePooledBrowser(executablePath),
      getLocalMermaidJsContent(),
    ]);
    acquired = true;

    const VIRTUAL_MERMAID_URL = "https://mermaid.local/mermaid.min.js";
    const playwrightHtml = html.replace(
      "/api/workflow/flowchart?asset=mermaid.js",
      VIRTUAL_MERMAID_URL
    );

    context = await browser.newContext({
      viewport: { width: 1440, height: 1080 },
      deviceScaleFactor: 2,
      javaScriptEnabled: true,
    });
    const page = await context.newPage();

    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url === VIRTUAL_MERMAID_URL || url.includes("mermaid.min.js")) {
        return route.fulfill({
          status: 200,
          contentType: "application/javascript; charset=utf-8",
          body: mermaidScript,
        });
      }
      if (url.startsWith("data:") || url.startsWith("about:") || url.startsWith("blob:")) {
        return route.continue();
      }
      return route.abort();
    });

    await page.setContent(playwrightHtml, { waitUntil: "load", timeout: 15_000 });
    await page.waitForSelector(".mermaid svg", { timeout: 15_000 });
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        })
    );
    await page.waitForTimeout(180);

    const hasSyntaxError = await page.evaluate(() => {
      const svg = document.querySelector(".mermaid svg");
      if (!svg) return true;
      const text = (svg.textContent || "").toLowerCase();
      return (
        svg.classList.contains("error") ||
        text.includes("syntax error in text") ||
        Boolean(document.querySelector(".mermaid .error-icon"))
      );
    });
    if (hasSyntaxError) {
      throw new Error("Mermaid 语法渲染报错，请重试或补充修改意见");
    }

    // Expand container padding cleanly so the SVG is never clipped
    await page.evaluate(() => {
      const svg = document.querySelector(".mermaid svg");
      const container = document.querySelector<HTMLElement>(".container");
      const diagram = document.querySelector<HTMLElement>(".mermaid");
      if (container) {
        container.style.maxWidth = "none";
        container.style.width = "fit-content";
        container.style.minWidth = "600px";
      }
      if (diagram) {
        diagram.style.padding = "16px";
        diagram.style.background = "#ffffff";
        diagram.style.borderRadius = "8px";
      }
      if (svg instanceof SVGElement) {
        svg.style.maxWidth = "none";
      }
    });

    const diagramLocator = page.locator(".mermaid");
    const pngBuffer = await diagramLocator.screenshot({ type: "png" });
    return {
      html,
      imageDataUrl: `data:image/png;base64,${pngBuffer.toString("base64")}`,
    };
  } catch (err) {
    logWarn("flowchart-renderer", "服务端流程图 PNG 渲染回退", {
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      html,
      warning:
        err instanceof Error
          ? `流程图图片服务端渲染失败（${err.message.slice(0, 100)}），已回退前端预览`
          : "流程图图片服务端渲染失败，已回退前端预览",
    };
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    if (acquired) {
      const { releasePooledBrowser } = await import("@/lib/browser");
      releasePooledBrowser();
    }
  }
}

export function getLocalMermaidJsPath(): string {
  return LOCAL_MERMAID_JS_PATH;
}
