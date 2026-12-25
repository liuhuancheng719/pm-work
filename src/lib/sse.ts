import { AgentRunError, type AgentProgressEvent } from "@/lib/codex";
import { logError } from "@/lib/logger";

export function wantsEventStream(req: Request): boolean {
  return (req.headers.get("accept") ?? "").toLowerCase().includes("text/event-stream");
}

function sanitizeUserErrorMessage(err: unknown): string {
  if (err instanceof AgentRunError) return err.message;
  if (err instanceof SyntaxError) return "AI 返回结果格式解析失败，请重试";
  if (err instanceof Error && err.message.trim()) {
    return err.message
      .trim()
      .replace(/([a-z][\w+.-]*:\/\/)[^/\s"'<>?#]*@/gi, "$1[已隐藏]@")
      .slice(0, 240);
  }
  return "生成失败，请重试";
}

/**
 * Wrap an async workflow handler into a Server-Sent Events response with 1s heartbeats
 * and automatic AbortSignal propagation when the client disconnects or cancels.
 */
export function createSseResponse(
  run: (
    emitProgress: (payload: AgentProgressEvent) => void,
    signal: AbortSignal
  ) => Promise<unknown>,
  stageLabel?: string,
  requestSignal?: AbortSignal
): Response {
  const encoder = new TextEncoder();
  const abortController = new AbortController();
  let closed = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const onRequestAbort = () => {
    closed = true;
    if (timer) clearInterval(timer);
    abortController.abort();
  };

  if (requestSignal) {
    if (requestSignal.aborted) {
      abortController.abort();
    } else {
      requestSignal.addEventListener("abort", onRequestAbort, { once: true });
    }
  }

  const cleanup = () => {
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
    requestSignal?.removeEventListener("abort", onRequestAbort);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const startedAt = Date.now();
      let lastChars = 0;

      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
          abortController.abort();
        }
      };

      const emitProgress = (payload: AgentProgressEvent) => {
        lastChars = Math.max(lastChars, payload.outputChars || 0);
        send("progress", {
          elapsedMs: payload.elapsedMs ?? Date.now() - startedAt,
          outputChars: lastChars,
          stage: stageLabel,
        });
      };

      send("progress", { elapsedMs: 0, outputChars: 0, stage: stageLabel });
      timer = setInterval(() => {
        send("progress", {
          elapsedMs: Date.now() - startedAt,
          outputChars: lastChars,
          stage: stageLabel,
        });
      }, 1000);

      void run(emitProgress, abortController.signal)
        .then((result) => {
          cleanup();
          send("result", result);
          if (!closed) {
            closed = true;
            controller.close();
          }
        })
        .catch((err) => {
          cleanup();
          if (!abortController.signal.aborted) {
            logError("sse", `${stageLabel || "流式任务"}失败`, {
              elapsedMs: Date.now() - startedAt,
              outputChars: lastChars,
              error: sanitizeUserErrorMessage(err),
            });
          }
          send("error", {
            error: sanitizeUserErrorMessage(err),
          });
          if (!closed) {
            closed = true;
            controller.close();
          }
        });
    },
    cancel() {
      closed = true;
      cleanup();
      abortController.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
