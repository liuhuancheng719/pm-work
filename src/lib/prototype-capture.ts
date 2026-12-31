import { createHash } from "node:crypto";
import {
  acquirePooledBrowser,
  findBrowserExecutable,
  releasePooledBrowser,
} from "@/lib/browser";
import { logInfo, logWarn } from "@/lib/logger";
import type { PrototypeCaptureItem } from "@/types/workbench";

const MAX_AUTO_CAPTURES = 8;
const VIEWPORT = { width: 1366, height: 860 };

interface PrototypeStateDescriptor {
  title: string;
  note: string;
}

export async function capturePrototypeStates(
  html: string
): Promise<{ captures: PrototypeCaptureItem[]; warning?: string }> {
  if (!html.trim()) {
    return { captures: [] };
  }

  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    logWarn("prototype-capture", "未检测到本机浏览器，跳过自动截屏");
    return {
      captures: [],
      warning: "未检测到本机 Chrome/Edge 浏览器，已跳过原型自动截屏（可在 Step 4 手动导入原型截图）",
    };
  }

  let acquired = false;
  let context: import("playwright-core").BrowserContext | undefined;
  try {
    const browser = await acquirePooledBrowser(executablePath);
    acquired = true;

    context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 1.5,
      javaScriptEnabled: true,
    });
    const page = await context.newPage();

    // Match the prototype CSP sandbox: block external network traffic
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("data:") || url.startsWith("about:") || url.startsWith("blob:")) {
        return route.continue();
      }
      return route.abort();
    });

    await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
    await page.waitForTimeout(280);

    async function waitSettled() {
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          })
      );
      await page.waitForTimeout(180);
    }

    async function takeSmartScreenshot(): Promise<Buffer> {
      const { hasModal, scrollHeight } = await page.evaluate(() => {
        const modalSelectors = [
          "dialog[open]",
          '[role="dialog"]',
          '[aria-modal="true"]',
          ".modal.open",
          ".modal.show",
          ".modal.active",
          ".drawer.open",
        ];
        let modalVisible = false;
        for (const selector of modalSelectors) {
          const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
          if (
            nodes.some((el) => {
              const style = window.getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              return (
                style.display !== "none" &&
                style.visibility !== "hidden" &&
                parseFloat(style.opacity || "1") > 0.05 &&
                rect.width > 40 &&
                rect.height > 40
              );
            })
          ) {
            modalVisible = true;
            break;
          }
        }
        return {
          hasModal: modalVisible,
          scrollHeight: Math.max(
            document.documentElement.scrollHeight,
            document.body?.scrollHeight ?? 0
          ),
        };
      });

      await page.evaluate(() => {
        const explicitSelectors = [
          "[data-proto-chrome]",
          "[data-prototype-bar]",
          "[data-demo-bar]",
          ".proto-bar",
          ".prototype-bar",
          ".proto-nav",
          ".proto-header",
          ".demo-bar",
          ".demo-nav",
          "#proto-bar",
          "#prototype-bar",
        ];
        const toHide = new Set<HTMLElement>();
        for (const selector of explicitSelectors) {
          for (const el of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
            toHide.add(el);
          }
        }
        // Heuristic fallback for unlabeled top prototype switcher bars
        const topCandidates = Array.from(
          document.querySelectorAll<HTMLElement>("body > div, body > header, body > nav")
        );
        for (const el of topCandidates) {
          if (toHide.has(el)) continue;
          const style = window.getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") continue;
          const rect = el.getBoundingClientRect();
          if (
            rect.top <= 4 &&
            rect.height >= 24 &&
            rect.height <= 76 &&
            rect.width >= window.innerWidth * 0.8
          ) {
            const text = (el.innerText || "").trim();
            const hasProtoHint =
              /原型|演示数据|重置演示|场景切换|切换页面|多页签/.test(text);
            const hasSwitcherControls =
              el.querySelectorAll("button, [data-nav], [data-tab]").length >= 2;
            if (hasProtoHint && hasSwitcherControls) {
              toHide.add(el);
            }
          }
        }
        for (const el of toHide) {
          el.dataset.pmCapturePrevDisplay = el.style.getPropertyValue("display");
          el.dataset.pmCapturePrevPriority = el.style.getPropertyPriority("display");
          el.dataset.pmCaptureHidden = "1";
          el.style.setProperty("display", "none", "important");
        }
      });

      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      );

      let buf: Buffer;
      try {
        if (hasModal) {
          buf = await page.screenshot({ type: "png", fullPage: false });
        } else if (scrollHeight <= 2000) {
          buf = await page.screenshot({ type: "png", fullPage: true });
        } else {
          buf = await page.screenshot({
            type: "png",
            clip: { x: 0, y: 0, width: VIEWPORT.width, height: 1800 },
          });
        }
      } finally {
        await page.evaluate(() => {
          const hidden = Array.from(
            document.querySelectorAll<HTMLElement>('[data-pm-capture-hidden="1"]')
          );
          for (const el of hidden) {
            const prev = el.dataset.pmCapturePrevDisplay ?? "";
            const priority = el.dataset.pmCapturePrevPriority ?? "";
            if (prev) {
              el.style.setProperty("display", prev, priority);
            } else {
              el.style.removeProperty("display");
            }
            delete el.dataset.pmCaptureHidden;
            delete el.dataset.pmCapturePrevDisplay;
            delete el.dataset.pmCapturePrevPriority;
          }
        });
      }
      return buf;
    }

    // 1. Prefer explicit window.__PROTOTYPE_STATES__ exposed by the generated prototype
    const declaredStates = await page.evaluate<PrototypeStateDescriptor[]>(() => {
      const w = window as unknown as {
        __PROTOTYPE_STATES__?: Array<{
          title?: unknown;
          note?: unknown;
          show?: unknown;
        }>;
      };
      if (!Array.isArray(w.__PROTOTYPE_STATES__)) return [];
      return w.__PROTOTYPE_STATES__
        .filter((item) => item && typeof item === "object")
        .slice(0, 8)
        .map((item, idx) => ({
          title:
            typeof item.title === "string" && item.title.trim()
              ? item.title.trim()
              : `界面状态 ${idx + 1}`,
          note: typeof item.note === "string" ? item.note.trim() : "",
        }));
    });

    const captures: PrototypeCaptureItem[] = [];
    const seenHashes = new Set<string>();

    if (declaredStates.length > 0) {
      for (let i = 0; i < Math.min(declaredStates.length, MAX_AUTO_CAPTURES); i++) {
        const meta = declaredStates[i];
        await page.evaluate(async (index) => {
          const w = window as unknown as {
            __PROTOTYPE_STATES__?: Array<{ show?: () => unknown }>;
          };
          const fn = w.__PROTOTYPE_STATES__?.[index]?.show;
          if (typeof fn === "function") {
            try {
              await Promise.race([
                Promise.resolve(fn()),
                new Promise<void>((resolve) => setTimeout(resolve, 3000)),
              ]);
            } catch {
              // ignore state switch errors and still attempt capture
            }
          }
        }, i);
        await waitSettled();
        const buf = await takeSmartScreenshot();
        const hash = createHash("sha256").update(buf).digest("hex");
        if (seenHashes.has(hash) && captures.length > 0) {
          continue;
        }
        seenHashes.add(hash);
        const seq = captures.length + 1;
        captures.push({
          id: `proto-${seq}`,
          title: meta.title,
          note: meta.note,
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
        });
      }
    }

    // 2. Fallback: capture initial state + try clicking visible tab buttons
    if (captures.length === 0) {
      await waitSettled();
      const initialBuf = await takeSmartScreenshot();
      const initialHash = createHash("sha256").update(initialBuf).digest("hex");
      seenHashes.add(initialHash);
      const pageTitle = await page.title().catch(() => "");
      captures.push({
        id: "proto-1",
        title: pageTitle?.trim() || "交互原型主界面",
        note: "原型默认主视图",
        dataUrl: `data:image/png;base64,${initialBuf.toString("base64")}`,
      });

      const tabCandidates = await page.evaluate(() => {
        const nodes = Array.from(
          document.querySelectorAll<HTMLElement>(
            '[role="tab"], [data-tab], .tab-btn, .tab-item, nav button'
          )
        );
        const results: { selectorIndex: number; text: string }[] = [];
        nodes.forEach((el, idx) => {
          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const text = (el.innerText || "").trim().replace(/\s+/g, " ");
          if (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            rect.width > 20 &&
            rect.height > 16 &&
            text.length >= 1 &&
            text.length <= 20
          ) {
            results.push({ selectorIndex: idx, text });
          }
        });
        return results.slice(0, 5);
      });

      for (const tab of tabCandidates) {
        if (captures.length >= MAX_AUTO_CAPTURES) break;
        const clicked = await page.evaluate((targetIdx) => {
          const nodes = Array.from(
            document.querySelectorAll<HTMLElement>(
              '[role="tab"], [data-tab], .tab-btn, .tab-item, nav button'
            )
          );
          const el = nodes[targetIdx];
          if (!el) return false;
          el.click();
          return true;
        }, tab.selectorIndex);
        if (!clicked) continue;
        await waitSettled();
        const buf = await takeSmartScreenshot();
        const hash = createHash("sha256").update(buf).digest("hex");
        if (seenHashes.has(hash)) continue;
        seenHashes.add(hash);
        const seq = captures.length + 1;
        captures.push({
          id: `proto-${seq}`,
          title: tab.text,
          note: `切换至「${tab.text}」视图的交互页面`,
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
        });
      }
    }

    logInfo("prototype-capture", "原型自动截屏完成", { count: captures.length });
    return { captures };
  } catch (err) {
    logWarn("prototype-capture", "原型自动截屏失败", { error: err });
    return {
      captures: [],
      warning: `原型自动截屏失败（${err instanceof Error ? err.message.slice(0, 120) : "未知错误"}），仍可打开链接查看原型`,
    };
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    if (acquired) {
      releasePooledBrowser();
    }
  }
}
