import { AgentRunError, type AgentProgressEvent } from "@/lib/codex";
import { logError } from "@/lib/logger";

export function wantsEventStream(req: Request): boolean {
  return (req.headers.get("accept") ?? "").toLowerCase().includes("text/event-stream");
}

/**
 * Wrap an async workflow handler into a Server-Sent Events response with 1s heartbeats.
 */
export function createSseResponse(
  run: (emitProgress: (payload: AgentProgressEvent) => void) => Promise<unknown>,
  stageLabel?: string
): Response {
  const encoder = new TextEncoder();
  let closed = false;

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
      const timer = setInterval(() => {
        send("progress", {
          elapsedMs: Date.now() - startedAt,
          outputChars: lastChars,
          stage: stageLabel,
        });
      }, 1000);

      void run(emitProgress)
        .then((result) => {
          clearInterval(timer);
          send("result", result);
          if (!closed) {
            closed = true;
            controller.close();
          }
        })
        .catch((err) => {
          clearInterval(timer);
          logError("sse", `${stageLabel || "流式任务"}失败`, {
            elapsedMs: Date.now() - startedAt,
            outputChars: lastChars,
          });
          send("error", {
            error: err instanceof AgentRunError ? err.message : "生成失败，请重试",
          });
          if (!closed) {
            closed = true;
            controller.close();
          }
        });
    },
    cancel() {
      closed = true;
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
