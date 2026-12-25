import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildAgentEnv,
  getAgentDefinition,
  normalizeAgentPreference,
  resolveAgentBinary,
  spawnAgentFile,
} from "@/lib/agents";
import { logError, logInfo } from "@/lib/logger";
import { readConfig } from "@/lib/storage";
import type { AgentCliId, AgentPreference } from "@/types/workbench";

export interface AgentProgressEvent {
  elapsedMs: number;
  outputChars: number;
}

/** A user-facing message assembled without CLI output. */
export class AgentRunError extends Error {}

export interface AgentRunOptions {
  timeoutMs?: number;
  cwd?: string;
  allowShellTool?: boolean;
  /** Use the CLI's text-only options by default when no images or shell are needed. */
  disableTools?: boolean;
  useOutputLastMessage?: boolean;
  /** Explicitly force a specific agent (used by Settings connectivity test) */
  agentId?: AgentCliId;
  /** Optional abort signal to terminate the running CLI process on disconnect/cancel. */
  signal?: AbortSignal;
  /** Optional progress callback invoked as stdout chunks arrive. */
  onProgress?: (event: AgentProgressEvent) => void;
}

export type CodexRunOptions = AgentRunOptions;

function appendImagePathsToPrompt(prompt: string, images: string[]): string {
  if (!images.length) return prompt;
  const list = images.map((file, idx) => `${idx + 1}. ${file}`).join("\n");
  return `${prompt}\n\n## 本地附图路径（如支持识图请结合以下图片文件）\n${list}`;
}

function readAgyResult(stdout: string) {
  const output = stdout.trimEnd();
  try {
    const event = JSON.parse(output.slice(output.lastIndexOf("\n") + 1)) as {
      event?: string;
      result?: { status?: string; response?: string; error?: string };
    } | null;
    return event?.event === "result" ? event.result : undefined;
  } catch {
    return undefined;
  }
}

interface BuiltCommand {
  args: string[];
  stdinPrompt?: string;
  lastMessagePath?: string;
  outDir?: string;
}

async function buildCommandForAgent(
  agentId: AgentCliId,
  prompt: string,
  images: string[],
  preference: AgentPreference,
  options?: AgentRunOptions
): Promise<BuiltCommand> {
  const model = preference.model.trim();
  const effort = preference.effort;
  const disableTools =
    images.length === 0 && !options?.allowShellTool && options?.disableTools !== false;
  const noMcpArgs = disableTools
    ? ["--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}']
    : [];

  if (agentId === "codex") {
    let outDir: string | undefined;
    let lastMessagePath: string | undefined;
    if (options?.useOutputLastMessage) {
      outDir = await mkdtemp(join(tmpdir(), "pm-workbench-agent-out-"));
      lastMessagePath = join(outDir, "last-message.txt");
    }
    return {
      args: [
        "exec",
        "--ignore-user-config",
        "--ignore-rules",
        "--ephemeral",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        ...(options?.allowShellTool ? [] : ["--disable", "shell_tool"]),
        ...(disableTools
          ? ["--disable", "shell_snapshot", "--disable", "view_image", "-c", "project_doc_max_bytes=0"]
          : []),
        "--disable",
        "multi_agent",
        "--disable",
        "plugins",
        "-c",
        'web_search="disabled"',
        ...(model ? ["-m", model] : []),
        ...(effort ? ["-c", `model_reasoning_effort="${effort}"`] : []),
        ...(lastMessagePath ? ["-o", lastMessagePath] : []),
        ...images.map((file) => `--image=${file}`),
        "--",
        "-",
      ],
      stdinPrompt: prompt,
      lastMessagePath,
      outDir,
    };
  }

  if (agentId === "qoderclicn" || agentId === "qodercli") {
    const attachmentArgs = images.flatMap((file) => ["--attachment", file]);
    return {
      args: [
        "-p",
        "--no-session-persistence",
        "-o",
        "text",
        ...(disableTools ? ["--tools", ""] : []),
        ...noMcpArgs,
        "--permission-mode",
        "dont_ask",
        ...(model ? ["-m", model] : []),
        ...(effort ? ["--reasoning-effort", effort] : []),
        ...attachmentArgs,
      ],
      stdinPrompt: prompt,
    };
  }

  if (agentId === "antigravity") {
    // agy has no verified session flag for omitting built-in tool definitions.
    const finalPrompt = appendImagePathsToPrompt(prompt, images);
    return {
      args: [
        "--disable-slash-commands",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        ...(model ? ["--model", model] : []),
        ...(effort ? ["--effort", effort] : []),
      ],
      stdinPrompt: JSON.stringify({ event: "user", message: { content: finalPrompt } }) + "\n",
    };
  }

  if (agentId === "claude") {
    return {
      args: [
        "-p",
        ...(disableTools ? ["--tools", ""] : []),
        ...noMcpArgs,
        ...(model ? ["--model", model] : []),
        ...(effort ? ["--effort", effort] : []),
      ],
      stdinPrompt: appendImagePathsToPrompt(prompt, images),
    };
  }

  if (agentId === "gemini") {
    const args = ["-p", "", ...(model ? ["-m", model] : [])];
    let outDir: string | undefined;
    if (disableTools) {
      outDir = await mkdtemp(join(tmpdir(), "pm-workbench-gemini-"));
      const policyPath = join(outDir, "no-tools.toml");
      try {
        await writeFile(policyPath, '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n');
      } catch (error) {
        await rm(outDir, { recursive: true, force: true }).catch(() => {});
        throw error;
      }
      args.push("--policy", policyPath);
    }
    return {
      args,
      stdinPrompt: appendImagePathsToPrompt(prompt, images),
      outDir,
    };
  }

  if (agentId === "grok") {
    return {
      args: [
        "--prompt",
        appendImagePathsToPrompt(prompt, images),
        ...(model ? ["--model", model] : []),
      ],
    };
  }

  if (agentId === "minimax") {
    return {
      args: [
        "exec",
        ...(disableTools ? ["--mode", "lightweight"] : []),
        appendImagePathsToPrompt(prompt, images),
      ],
    };
  }

  if (agentId === "deepseek") {
    return {
      args: [
        "--profile",
        "headless",
        appendImagePathsToPrompt(prompt, images),
      ],
    };
  }

  if (agentId === "glm") {
    return {
      args: [
        "-p",
        ...(model ? ["--model", model] : []),
      ],
      stdinPrompt: appendImagePathsToPrompt(prompt, images),
    };
  }

  if (agentId === "trae") {
    return {
      args: [
        "run",
        appendImagePathsToPrompt(prompt, images),
      ],
    };
  }

  if (agentId === "hermes") {
    const imageArgs = images.flatMap((file) => ["--image", file]);
    return {
      args: [
        "chat",
        "-Q",
        "--ignore-user-config",
        "--ignore-rules",
        ...(model ? ["-m", model] : []),
        ...(effort ? ["--reasoning", effort] : []),
        ...imageArgs,
        "-q",
        prompt,
      ],
    };
  }

  if (agentId === "cursor") {
    return {
      args: [
        "-p",
        ...(model ? ["--model", model] : []),
        appendImagePathsToPrompt(prompt, images),
      ],
    };
  }

  if (agentId === "opencode") {
    return {
      args: [
        "run",
        ...(model ? ["-m", model] : []),
        appendImagePathsToPrompt(prompt, images),
      ],
    };
  }

  if (agentId === "copilot") {
    return {
      args: [
        "-sp",
        appendImagePathsToPrompt(prompt, images),
      ],
    };
  }

  if (agentId === "qwen") {
    return {
      args: [
        "-p",
        ...(model ? ["-m", model] : []),
        appendImagePathsToPrompt(prompt, images),
      ],
    };
  }

  if (agentId === "kimi") {
    return {
      args: [
        "-p",
        appendImagePathsToPrompt(prompt, images),
        ...(model ? ["-m", model] : []),
      ],
    };
  }

  // codebuddy
  return {
    args: [
      "-p",
      ...noMcpArgs,
      ...(model ? ["--model", model] : []),
    ],
    stdinPrompt: appendImagePathsToPrompt(prompt, images),
  };
}

export async function generateWithAgent(
  prompt: string,
  images: string[] = [],
  options?: AgentRunOptions
): Promise<string> {
  const config = await readConfig();
  let agentId = options?.agentId;
  if (!agentId) {
    if (!config.selectedAgentId) {
      throw new AgentRunError("请先点击右上角「设置」，选择并绑定已安装的 AI 代理 CLI");
    }
    agentId = config.selectedAgentId;
  }

  const def = getAgentDefinition(agentId);
  if (!def) {
    throw new AgentRunError("当前绑定的 AI 代理无效，请在设置中重新选择");
  }

  const command = resolveAgentBinary(def.binary);
  if (!command) {
    throw new AgentRunError(
      `未检测到已安装的 ${def.name}（${def.binary}），请先安装或在设置中切换其他代理`
    );
  }

  const savedPref = config.agentPreferences?.[agentId];
  const preference = normalizeAgentPreference(def, savedPref);

  const timeoutMs = options?.timeoutMs ?? 240_000;
  const cwd = options?.cwd || tmpdir();
  const startedAt = Date.now();
  const built = await buildCommandForAgent(agentId, prompt, images, preference, options);

  logInfo("agent", `开始调用 ${def.name}`, {
    agentId,
    binary: def.binary,
    model: preference.model || "default",
    effort: preference.effort || "default",
    promptChars: prompt.length,
    imageCount: images.length,
    timeoutMs,
    cwd,
  });

  try {
    const result = await spawnAgentFile(command, built.args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      env: buildAgentEnv(),
      stdinPrompt: built.stdinPrompt,
      signal: options?.signal,
      onStdoutChunk: (_chunk, totalStdout) => {
        options?.onProgress?.({
          elapsedMs: Date.now() - startedAt,
          outputChars: totalStdout.length,
        });
      },
    });

    const durationMs = Date.now() - startedAt;
    if (result.aborted || options?.signal?.aborted) {
      logInfo("agent", `${def.name} 已取消执行`, { agentId, durationMs });
      throw new AgentRunError("已取消当前 AI 生成任务");
    }

    const out = result.stdout;
    const stderr = result.stderr;
    const agyResult = agentId === "antigravity" ? readAgyResult(out) : undefined;
    const response =
      agentId === "antigravity"
        ? agyResult?.status === "SUCCESS"
          ? agyResult.response
          : undefined
        : out;
    const failed = Boolean(result.error) || result.code !== 0 || result.timedOut || typeof response !== "string";

    if (failed) {
      const errno = result.error?.code;
      const agyError = typeof agyResult?.error === "string" ? agyResult.error : "";
      const detail = stderr.trim() || (agentId === "antigravity" ? agyError : out.trim());
      logError("agent", `${def.name} 执行失败`, {
        agentId,
        durationMs,
        code: errno ?? result.code,
        killed: result.killed,
        timedOut: result.timedOut,
        outputChars: out.length,
        stderrChars: stderr.length,
      });
      if (result.timedOut || result.killed || errno === "ETIMEDOUT") {
        const effortHint = preference.effort ? `（当前思考等级：${preference.effort}）` : "";
        throw new AgentRunError(
          `${def.name} 响应超时${effortHint}，请调低思考等级、精简内容或稍后重试`
        );
      } else if (errno === "ENOENT") {
        throw new AgentRunError(`未检测到本地 ${def.binary} 命令，请确认已安装`);
      } else if (
        errno === "ENAMETOOLONG" ||
        (process.platform === "win32" && !built.stdinPrompt && prompt.length > 7500)
      ) {
        throw new AgentRunError(
          `${def.name} 命令行参数超出系统长度上限，请切换支持标准输入的代理（如 Codex / Claude / Antigravity / Qoder / Gemini）或精简上下文`
        );
      } else if (agentId === "antigravity" && /input-format|output-format/i.test(detail)) {
        throw new AgentRunError("请更新 Antigravity CLI 以使用 stream-json 输入，或切换其他代理");
      } else if (/login|auth|unauthorized|not logged|未登录/i.test(detail)) {
        const loginCmd = def.installGuides[process.platform === "win32" ? "win" : "mac"].loginCommand;
        throw new AgentRunError(`${def.name} 尚未登录，请先在终端执行「${loginCmd}」完成授权`);
      } else {
        throw new AgentRunError(`${def.name} 生成失败，请稍后重试或检查登录状态`);
      }
    }

    logInfo("agent", `${def.name} 执行完成`, {
      agentId,
      durationMs,
      outputChars: response.length,
    });

    if (built.lastMessagePath) {
      const lastMessage = await readFile(built.lastMessagePath, "utf-8").catch(() => "");
      if (lastMessage.trim()) return lastMessage;
    }
    return response;
  } finally {
    if (built.outDir) {
      await rm(built.outDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export const generateWithCodex = generateWithAgent;
