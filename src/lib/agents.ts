import {
  execFile,
  spawn,
  type ExecFileException,
  type ExecFileOptionsWithStringEncoding,
} from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type {
  AgentCliId,
  AgentCliStatus,
  AgentGuidePlatform,
  AgentModelOption,
  AgentPlatformGuide,
  AgentPreference,
  AgentReasoningEffort,
} from "@/types/workbench";

export interface AgentCliDefinition {
  id: AgentCliId;
  name: string;
  description: string;
  binary: string;
  commandPreview: string;
  installGuides: Record<AgentGuidePlatform, AgentPlatformGuide>;
  docsUrl: string;
  supportsEffort: boolean;
  supportedEfforts: AgentReasoningEffort[];
  presetModels?: AgentModelOption[];
}

export function getCurrentAgentGuidePlatform(): AgentGuidePlatform {
  return process.platform === "win32" ? "win" : "mac";
}

export const AGENT_CLI_DEFINITIONS: readonly AgentCliDefinition[] = [
  {
    id: "codex",
    name: "Codex",
    description: "OpenAI 官方命令行代理",
    binary: "codex",
    commandPreview: "codex exec",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "npm install -g @openai/codex",
        loginCommand: "codex login",
      },
      win: {
        shellLabel: "Windows PowerShell / CMD",
        installCommand: "npm install -g @openai/codex",
        loginCommand: "codex login",
        installNote: "若 PowerShell 提示禁止运行脚本，可改用 CMD，或先执行 Set-ExecutionPolicy -Scope CurrentUser RemoteSigned。",
      },
    },
    docsUrl: "https://github.com/openai/codex",
    supportsEffort: true,
    supportedEfforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
  },
  {
    id: "qoderclicn",
    name: "Qoder CLI 中国版",
    description: "Qoder 命令行工具（国内版）",
    binary: "qoderclicn",
    commandPreview: "qoderclicn -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl -fsSL https://qoder.com/install | bash",
        loginCommand: "qoderclicn login",
        installNote: "若使用官方安装包，请按页面提示安装中国版 CLI 后在终端执行 qoderclicn login 登录。",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "irm https://static.qoder.com.cn/qoder-cli-cn/install.ps1 | iex",
        loginCommand: "qoderclicn login",
        installNote: "安装完成后请重开终端窗口，再执行登录；也可使用 npm install -g @qodercn-ai/qoderclicn 安装。",
      },
    },
    docsUrl: "https://qoder.com/cli",
    supportsEffort: true,
    supportedEfforts: ["low", "medium", "high"],
    presetModels: [
      { id: "auto", label: "Auto（智能路由）" },
      { id: "efficient", label: "Efficient（高效快速）" },
      { id: "performance", label: "Performance（高性能）" },
      { id: "ultimate", label: "Ultimate（旗舰深度）" },
    ],
  },
  {
    id: "qodercli",
    name: "Qoder CLI",
    description: "Qoder 命令行工具（国际版）",
    binary: "qodercli",
    commandPreview: "qodercli -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl -fsSL https://qoder.com/install | bash",
        loginCommand: "qodercli login",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "irm https://qoder.com/install.ps1 | iex",
        loginCommand: "qodercli login",
        installNote: "安装完成后请重开终端窗口再执行登录；也可使用 npm install -g @qoder-ai/qodercli 安装。",
      },
    },
    docsUrl: "https://qoder.com/cli",
    supportsEffort: true,
    supportedEfforts: ["low", "medium", "high"],
    presetModels: [
      { id: "auto", label: "Auto（智能路由）" },
      { id: "efficient", label: "Efficient（高效快速）" },
      { id: "performance", label: "Performance（高性能）" },
      { id: "ultimate", label: "Ultimate（旗舰深度）" },
    ],
  },
  {
    id: "antigravity",
    name: "Antigravity",
    description: "Google Antigravity 命令行代理",
    binary: "agy",
    commandPreview: "agy -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "agy install",
        loginCommand: "agy",
        installNote: "请先安装 Antigravity 客户端，并在设置或终端启用 agy CLI。",
      },
      win: {
        shellLabel: "Windows PowerShell / CMD",
        installCommand: "agy install",
        loginCommand: "agy",
        installNote: "请先安装 Antigravity Windows 客户端并启用 agy CLI，确认 agy 已加入系统 PATH 后重开终端执行登录。",
      },
    },
    docsUrl: "https://antigravity.google",
    supportsEffort: true,
    supportedEfforts: ["low", "medium", "high", "xhigh", "max"],
  },
  {
    id: "codebuddy",
    name: "CodeBuddy / WorkBuddy CLI",
    description: "腾讯 CodeBuddy 命令行引擎（WorkBuddy CLI）",
    binary: "codebuddy",
    commandPreview: "codebuddy -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl -fsSL https://www.codebuddy.cn/cli/install.sh | bash",
        loginCommand: "codebuddy",
        installNote: "纯桌面版 WorkBuddy 需额外安装此 CLI 才能被工作台调用。",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "irm https://www.codebuddy.cn/cli/install.ps1 | iex",
        loginCommand: "codebuddy",
        installNote: "纯桌面版 WorkBuddy 需额外安装此 CLI；也可通过 npm install -g @tencent-ai/codebuddy-code 安装，安装后重开终端登录。",
      },
    },
    docsUrl: "https://www.codebuddy.cn/cli",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "claude",
    name: "Claude Code",
    description: "Anthropic 官方命令行代理",
    binary: "claude",
    commandPreview: "claude -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "npm install -g @anthropic-ai/claude-code",
        loginCommand: "claude",
      },
      win: {
        shellLabel: "Windows PowerShell / CMD",
        installCommand: "npm install -g @anthropic-ai/claude-code",
        loginCommand: "claude",
      },
    },
    docsUrl: "https://docs.anthropic.com/en/docs/claude-code",
    supportsEffort: true,
    supportedEfforts: ["low", "medium", "high", "max"],
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    description: "Google Gemini 官方命令行代理",
    binary: "gemini",
    commandPreview: "gemini -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "npm install -g @google/gemini-cli",
        loginCommand: "gemini",
      },
      win: {
        shellLabel: "Windows PowerShell / CMD",
        installCommand: "npm install -g @google/gemini-cli",
        loginCommand: "gemini",
      },
    },
    docsUrl: "https://github.com/google-gemini/gemini-cli",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "grok",
    name: "Grok CLI",
    description: "xAI Grok 命令行代理",
    binary: "grok",
    commandPreview: "grok --prompt",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl -fsSL https://grok.com/product/build/install.sh | bash",
        loginCommand: "grok login",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "irm https://grok.com/product/build/install.ps1 | iex",
        loginCommand: "grok login",
      },
    },
    docsUrl: "https://grok.com",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "minimax",
    name: "MiniMax Code",
    description: "MiniMax 官方命令行代理（mcode）",
    binary: "mcode",
    commandPreview: "mcode exec",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "npm install -g @minimax-ai/code",
        loginCommand: "mcode",
      },
      win: {
        shellLabel: "Windows PowerShell / CMD",
        installCommand: "npm install -g @minimax-ai/code",
        loginCommand: "mcode",
      },
    },
    docsUrl: "https://github.com/MiniMax-AI/minimax-code",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "deepseek",
    name: "DeepSeek Harness",
    description: "DeepSeek 官方代理启动器（dsh）",
    binary: "dsh",
    commandPreview: "dsh --profile headless",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "npm install -g @deepseek-ai/dsh",
        loginCommand: "dsh",
      },
      win: {
        shellLabel: "Windows PowerShell / CMD",
        installCommand: "npm install -g @deepseek-ai/dsh",
        loginCommand: "dsh",
      },
    },
    docsUrl: "https://github.com/deepseek-ai/dsh",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "glm",
    name: "GLM CLI",
    description: "智谱 GLM 命令行代理",
    binary: "glm",
    commandPreview: "glm -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl -fsSL https://raw.githubusercontent.com/xqsit94/glm/main/install.sh | bash",
        loginCommand: "glm token set",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "irm https://raw.githubusercontent.com/xqsit94/glm/main/install.ps1 | iex",
        loginCommand: "glm token set",
      },
    },
    docsUrl: "https://bigmodel.cn",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "trae",
    name: "Trae CLI",
    description: "字节跳动 Trae 命令行代理（trae-cli）",
    binary: "trae-cli",
    commandPreview: "trae-cli run",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "uv tool install trae-agent",
        loginCommand: "trae-cli --help",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "uv tool install trae-agent",
        loginCommand: "trae-cli --help",
      },
    },
    docsUrl: "https://github.com/bytedance/trae-agent",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "hermes",
    name: "Hermes Agent",
    description: "Nous Research 智能体命令行工具",
    binary: "hermes",
    commandPreview: "hermes chat -Q -q",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash",
        loginCommand: "hermes setup",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "irm https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.ps1 | iex",
        loginCommand: "hermes setup",
      },
    },
    docsUrl: "https://github.com/NousResearch/hermes-agent",
    supportsEffort: true,
    supportedEfforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
  },
  {
    id: "cursor",
    name: "Cursor CLI",
    description: "Cursor 官方命令行代理（cursor-agent）",
    binary: "cursor-agent",
    commandPreview: "cursor-agent -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl https://cursor.com/install -fsS | bash",
        loginCommand: "cursor-agent login",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "irm 'https://cursor.com/install?win32=true' | iex",
        loginCommand: "cursor-agent login",
      },
    },
    docsUrl: "https://cursor.com/cli",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "opencode",
    name: "OpenCode",
    description: "开源多模型命令行代理",
    binary: "opencode",
    commandPreview: "opencode run",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl -fsSL https://opencode.ai/install | bash",
        loginCommand: "opencode",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "npm install -g opencode-ai",
        loginCommand: "opencode",
      },
    },
    docsUrl: "https://opencode.ai",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "copilot",
    name: "GitHub Copilot CLI",
    description: "GitHub 官方独立命令行代理",
    binary: "copilot",
    commandPreview: "copilot -sp",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "npm install -g @github/copilot",
        loginCommand: "copilot",
      },
      win: {
        shellLabel: "Windows PowerShell / CMD",
        installCommand: "npm install -g @github/copilot",
        loginCommand: "copilot",
      },
    },
    docsUrl: "https://github.com/features/copilot/cli",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "qwen",
    name: "Qwen Code CLI",
    description: "阿里通义千问官方命令行代理",
    binary: "qwen",
    commandPreview: "qwen -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "npm install -g @qwen-code/qwen-code@latest",
        loginCommand: "qwen",
      },
      win: {
        shellLabel: "Windows PowerShell / CMD",
        installCommand: "npm install -g @qwen-code/qwen-code@latest",
        loginCommand: "qwen",
      },
    },
    docsUrl: "https://github.com/QwenLM/qwen-code",
    supportsEffort: false,
    supportedEfforts: [],
  },
  {
    id: "kimi",
    name: "Kimi Code CLI",
    description: "月之暗面 Kimi 官方命令行代理",
    binary: "kimi",
    commandPreview: "kimi -p",
    installGuides: {
      mac: {
        shellLabel: "macOS 终端",
        installCommand: "curl -fsSL https://code.kimi.com/kimi-code/install.sh | bash",
        loginCommand: "kimi",
      },
      win: {
        shellLabel: "Windows PowerShell",
        installCommand: "irm https://code.kimi.com/kimi-code/install.ps1 | iex",
        loginCommand: "kimi",
      },
    },
    docsUrl: "https://github.com/MoonshotAI/kimi-cli",
    supportsEffort: false,
    supportedEfforts: [],
  },
];

const AGENT_MAP = new Map<AgentCliId, AgentCliDefinition>(
  AGENT_CLI_DEFINITIONS.map((def) => [def.id, def])
);

const VALID_EFFORTS = new Set<AgentReasoningEffort>([
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
]);

const EFFORT_ORDER: readonly AgentReasoningEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
];

const AGY_EFFORT_SUFFIX_RE = /-(low|medium|high|xhigh|max)$/i;
const AGY_LABEL_EFFORT_RE = /\s*\((low|medium|high|xhigh|max)\)\s*$/i;

interface CachedModelsResult {
  items: AgentModelOption[];
  hint?: string;
  fetchedAt: number;
}

const agyModelsCache: CachedModelsResult = {
  items: [],
  fetchedAt: 0,
};

const qoderModelsCache: Record<string, CachedModelsResult> = {};

export function getAgentDefinition(id: AgentCliId): AgentCliDefinition | undefined {
  return AGENT_MAP.get(id);
}

export function isValidAgentId(value: unknown): value is AgentCliId {
  return typeof value === "string" && AGENT_MAP.has(value as AgentCliId);
}

export function isValidReasoningEffort(value: unknown): value is AgentReasoningEffort {
  return value === "" || (typeof value === "string" && VALID_EFFORTS.has(value as AgentReasoningEffort));
}

function getExtraSearchDirs(): string[] {
  const home = homedir();
  const nodeBin = path.dirname(process.execPath);
  if (process.platform === "win32") {
    const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
    const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    return [
      nodeBin,
      path.join(appData, "npm"),
      path.join(home, ".local", "bin"),
      path.join(home, ".qoder-cn", "bin"),
      path.join(home, ".qoder", "bin"),
      path.join(localAppData, "Programs"),
      path.join(localAppData, "Programs", "Antigravity", "resources", "app", "bin"),
    ];
  }
  return [
    path.join(home, ".local", "bin"),
    nodeBin,
    "/opt/homebrew/bin",
    "/usr/local/bin",
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".qoder-cn", "bin"),
    path.join(home, ".qoder", "bin"),
  ];
}

export function buildAgentEnv(): NodeJS.ProcessEnv {
  const current = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const merged = Array.from(new Set([...getExtraSearchDirs(), ...current]));
  return {
    ...process.env,
    PATH: merged.join(path.delimiter),
  };
}

function isExecutableFile(filePath: string): boolean {
  if (!existsSync(filePath)) return false;
  if (process.platform === "win32") return true;
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveAgentBinary(binary: string): string | undefined {
  const envDirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  const dirs = Array.from(new Set([...getExtraSearchDirs(), ...envDirs]));
  const names =
    process.platform === "win32"
      ? [`${binary}.cmd`, `${binary}.exe`, `${binary}.bat`, binary]
      : [binary];

  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExecutableFile(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

function quoteBatchArgument(arg: string): string {
  if (/[\r\n]/.test(arg)) {
    throw new Error("Windows batch arguments cannot contain line breaks");
  }
  // Balanced quotes keep metacharacters literal when a shim forwards %*.
  const quoted = arg.replace(/\\+|"/g, (part, offset: number) => {
    if (part === '"') return '""';
    const next = arg[offset + part.length];
    return next === '"' || next === undefined ? part + part : part;
  });
  // The empty %cd% substring prevents cmd.exe from expanding literal %VAR%.
  return `"${quoted.replace(/%/g, "%%cd:~,%")}"`;
}

export interface SpawnAgentResult {
  stdout: string;
  stderr: string;
  code: number | null;
  killed: boolean;
  timedOut: boolean;
  aborted?: boolean;
  error?: NodeJS.ErrnoException;
}

export interface SpawnAgentOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeout?: number;
  maxBuffer?: number;
  stdinPrompt?: string;
  signal?: AbortSignal;
  onStdoutChunk?: (chunk: string, totalStdout: string) => void;
  onStderrChunk?: (chunk: string, totalStderr: string) => void;
}

/**
 * Spawn an AI agent CLI process and stream stdout/stderr chunks as they arrive.
 */
export function spawnAgentFile(
  executablePath: string,
  args: string[],
  options: SpawnAgentOptions
): Promise<SpawnAgentResult> {
  return new Promise((resolve) => {
    const isWinBatch =
      process.platform === "win32" && /\.(?:cmd|bat)$/i.test(executablePath);
    const cmd = isWinBatch ? process.env.ComSpec || "cmd.exe" : executablePath;
    const cmdArgs = isWinBatch
      ? [
          "/d",
          "/e:on",
          "/v:off",
          "/s",
          "/c",
          `"${[path.win32.normalize(executablePath), ...args].map(quoteBatchArgument).join(" ")}"`,
        ]
      : args;

    const child = spawn(cmd, cmdArgs, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsVerbatimArguments: isWinBatch,
    });

    const maxBuffer = options.maxBuffer ?? 8 * 1024 * 1024;
    let stdout = "";
    let stderr = "";
    let totalBytes = 0;
    let timedOut = false;
    let aborted = false;
    let killed = false;
    let settled = false;
    let spawnErr: NodeJS.ErrnoException | undefined;

    const terminateChild = () => {
      killed = true;
      if (process.platform === "win32" && child.pid) {
        try {
          const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true,
          });
          killer.on("error", () => {});
          killer.unref();
        } catch {
          // fallback to child.kill below
        }
      }
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore already exited child
      }
      setTimeout(() => {
        if (!settled) {
          try {
            child.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
      }, 2000).unref();
    };

    const onAbort = () => {
      if (settled) return;
      aborted = true;
      terminateChild();
    };

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve({ stdout, stderr, code, killed, timedOut, aborted, error: spawnErr });
    };

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
      } else {
        options.signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    const timer =
      options.timeout && options.timeout > 0
        ? setTimeout(() => {
            timedOut = true;
            terminateChild();
          }, options.timeout)
        : undefined;

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");

    child.stdout?.on("data", (chunk: string) => {
      totalBytes += Buffer.byteLength(chunk, "utf8");
      if (totalBytes > maxBuffer) {
        terminateChild();
        return;
      }
      stdout += chunk;
      options.onStdoutChunk?.(chunk, stdout);
    });

    child.stderr?.on("data", (chunk: string) => {
      totalBytes += Buffer.byteLength(chunk, "utf8");
      if (totalBytes > maxBuffer) {
        terminateChild();
        return;
      }
      stderr += chunk;
      options.onStderrChunk?.(chunk, stderr);
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      spawnErr = err;
      finish(null);
    });

    child.on("close", (code) => {
      finish(code);
    });

    child.stdin?.on("error", () => {});
    if (options.stdinPrompt !== undefined) {
      child.stdin?.end(options.stdinPrompt);
    } else {
      child.stdin?.end();
    }
  });
}

export function execAgentFile(
  executablePath: string,
  args: string[],
  options: ExecFileOptionsWithStringEncoding,
  callback: (err: ExecFileException | null, stdout: string, stderr: string) => void
) {
  if (process.platform !== "win32" || !/\.(?:cmd|bat)$/i.test(executablePath)) {
    return execFile(executablePath, args, options, callback);
  }

  const command = [path.win32.normalize(executablePath), ...args].map(quoteBatchArgument).join(" ");
  return execFile(
    process.env.ComSpec || "cmd.exe",
    ["/d", "/e:on", "/v:off", "/s", "/c", `"${command}"`],
    { ...options, windowsVerbatimArguments: true },
    callback
  );
}

async function readBinaryVersion(executablePath: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execAgentFile(
      executablePath,
      ["--version"],
      { timeout: 3000, maxBuffer: 64 * 1024, env: buildAgentEnv() },
      (err, stdout, stderr) => {
        if (err) {
          resolve(undefined);
          return;
        }
        const raw = `${stdout || ""}\n${stderr || ""}`
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find(Boolean);
        resolve(raw ? raw.slice(0, 60) : undefined);
      }
    );
  });
}

async function loadCodexModels(): Promise<AgentModelOption[]> {
  try {
    const cachePath = path.join(homedir(), ".codex", "models_cache.json");
    const raw = await readFile(cachePath, "utf-8");
    const parsed = JSON.parse(raw) as {
      models?: Array<{
        slug?: string;
        display_name?: string;
        visibility?: string;
        supported_reasoning_levels?: Array<{ effort?: string }>;
      }>;
    };
    if (!Array.isArray(parsed.models)) return [];
    const seen = new Set<string>();
    const options: AgentModelOption[] = [];
    for (const item of parsed.models) {
      if (item.visibility === "hide") continue;
      const id = typeof item.slug === "string" ? item.slug.trim() : "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const efforts = Array.isArray(item.supported_reasoning_levels)
        ? item.supported_reasoning_levels
            .map((lvl) => lvl.effort)
            .filter((eff): eff is AgentReasoningEffort =>
              typeof eff === "string" && VALID_EFFORTS.has(eff as AgentReasoningEffort)
            )
        : undefined;
      options.push({
        id,
        label: item.display_name?.trim() || id,
        efforts: efforts?.length ? efforts : undefined,
      });
    }
    return options;
  } catch {
    return [];
  }
}

export function normalizeAgentPreference(
  def: AgentCliDefinition,
  preference?: AgentPreference,
  availableModels?: AgentModelOption[]
): AgentPreference {
  let model = preference?.model?.trim() || "";
  let effort: AgentReasoningEffort = def.supportsEffort ? preference?.effort || "" : "";

  if (def.id === "antigravity" && model) {
    if (model.startsWith("gemini-pro-orchestrator")) {
      effort = "";
    } else {
      const suffixMatch = model.match(AGY_EFFORT_SUFFIX_RE);
      if (suffixMatch) {
        const baseId = model.slice(0, -suffixMatch[0].length);
        const suffixEffort = suffixMatch[1].toLowerCase() as AgentReasoningEffort;
        if (baseId) {
          model = baseId;
          if (!effort && VALID_EFFORTS.has(suffixEffort)) {
            effort = suffixEffort;
          }
        }
      }
    }
  }

  if (effort) {
    const matched = availableModels?.find((m) => m.id === model);
    if (matched && Array.isArray(matched.efforts)) {
      if (!matched.efforts.includes(effort)) {
        effort = "";
      }
    } else if (!def.supportedEfforts.includes(effort)) {
      effort = "";
    }
  }

  return { model, effort };
}

async function loadAgyModels(
  executablePath: string,
  forceRefresh = false
): Promise<{ items: AgentModelOption[]; hint?: string }> {
  const now = Date.now();
  if (!forceRefresh && agyModelsCache.items.length > 0 && now - agyModelsCache.fetchedAt < 600_000) {
    return { items: agyModelsCache.items, hint: agyModelsCache.hint };
  }
  const output = await new Promise<string>((resolve) => {
    execAgentFile(
      executablePath,
      ["models"],
      { timeout: 15_000, maxBuffer: 256 * 1024, env: buildAgentEnv() },
      (err, stdout) => {
        if (err) {
          resolve("");
          return;
        }
        resolve(stdout || "");
      }
    );
  });

  const grouped = new Map<
    string,
    { id: string; label: string; efforts: Set<AgentReasoningEffort> }
  >();
  const order: string[] = [];

  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("Fetching")) continue;
    const parts = trimmed.split(/\t+/);
    if (parts.length < 2) continue;
    const rawId = parts[0].trim();
    const rawLabel = parts[1].trim();
    if (!rawId) continue;

    const suffixMatch = rawId.match(AGY_EFFORT_SUFFIX_RE);
    const baseId = suffixMatch ? rawId.slice(0, -suffixMatch[0].length) : rawId;
    const baseLabel = suffixMatch
      ? rawLabel.replace(AGY_LABEL_EFFORT_RE, "").trim() || baseId
      : rawLabel || rawId;

    let entry = grouped.get(baseId);
    if (!entry) {
      entry = { id: baseId, label: baseLabel, efforts: new Set<AgentReasoningEffort>() };
      grouped.set(baseId, entry);
      order.push(baseId);
    }
    if (suffixMatch) {
      const eff = suffixMatch[1].toLowerCase() as AgentReasoningEffort;
      if (VALID_EFFORTS.has(eff)) {
        entry.efforts.add(eff);
      }
    }
  }

  const options: AgentModelOption[] = order.map((id) => {
    const entry = grouped.get(id)!;
    const sortedEfforts = EFFORT_ORDER.filter((eff) => entry.efforts.has(eff));
    return {
      id: entry.id,
      label: entry.label,
      efforts: sortedEfforts,
    };
  });

  if (options.length > 0) {
    agyModelsCache.items = options;
    agyModelsCache.fetchedAt = now;
  }
  return { items: options.length > 0 ? options : agyModelsCache.items };
}

async function loadQoderModels(
  def: AgentCliDefinition,
  executablePath: string,
  forceRefresh = false
): Promise<{ items: AgentModelOption[]; hint?: string }> {
  const presets = def.presetModels || [];
  const cached = qoderModelsCache[def.id];
  const now = Date.now();
  if (!forceRefresh && cached && now - cached.fetchedAt < 300_000) {
    return { items: cached.items, hint: cached.hint };
  }

  const { stdout, stderr } = await new Promise<{ stdout: string; stderr: string }>((resolve) => {
    execAgentFile(
      executablePath,
      ["--list-models"],
      { timeout: 10_000, maxBuffer: 256 * 1024, env: buildAgentEnv() },
      (_err, out, errOut) => {
        resolve({ stdout: out || "", stderr: errOut || "" });
      }
    );
  });

  const combined = `${stdout}\n${stderr}`.trim();
  if (/not logged in|please login|未登录|authenticate/i.test(combined)) {
    const loginCmd = def.installGuides[getCurrentAgentGuidePlatform()].loginCommand;
    const result: CachedModelsResult = {
      items: presets,
      hint: `当前 ${def.name} 尚未登录，请先在终端执行「${loginCmd}」登录并点击「刷新」获取账号模型列表（下方为内置档位）。`,
      fetchedAt: now,
    };
    qoderModelsCache[def.id] = result;
    return { items: result.items, hint: result.hint };
  }

  const presetMap = new Map(presets.map((p) => [p.id.toLowerCase(), p]));
  const parsed: AgentModelOption[] = [];
  const seen = new Set<string>();

  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.replace(/\x1b\[[0-9;]*m/g, "").trim();
    if (
      !line ||
      /^[-=─│┌┐└┘├┤┬┴┼]+$/.test(line) ||
      /^(available|models?|name|model|id|tier|fetching)/i.test(line)
    ) {
      continue;
    }
    const cleaned = line.replace(/^[*•\-]\s+/, "").trim();
    const cols = cleaned.split(/\t+|\s{2,}/).map((s) => s.trim()).filter(Boolean);
    const id = (cols[0] || "").replace(/^`+|`+$/g, "");
    if (!id || !/^[a-zA-Z0-9._:/-]+$/.test(id)) continue;
    const key = id.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const preset = presetMap.get(key);
    const label = cols[1] || preset?.label || id;
    parsed.push({ id, label });
  }

  const merged: AgentModelOption[] = [...parsed];
  for (const preset of presets) {
    if (!seen.has(preset.id.toLowerCase())) {
      merged.push(preset);
    }
  }

  const result: CachedModelsResult = {
    items: merged.length > 0 ? merged : presets,
    fetchedAt: now,
  };
  qoderModelsCache[def.id] = result;
  return { items: result.items };
}

async function loadModelsForAgent(
  def: AgentCliDefinition,
  resolvedPath?: string,
  forceRefresh = false
): Promise<{ items: AgentModelOption[]; hint?: string }> {
  if (!resolvedPath) return { items: def.presetModels || [] };
  if (def.id === "codex") {
    return { items: await loadCodexModels() };
  }
  if (def.id === "antigravity") {
    return loadAgyModels(resolvedPath, forceRefresh);
  }
  if (def.id === "qoderclicn" || def.id === "qodercli") {
    return loadQoderModels(def, resolvedPath, forceRefresh);
  }
  return { items: def.presetModels || [] };
}

export function buildCommandPreview(
  def: AgentCliDefinition,
  pref: AgentPreference
): string {
  const parts = [def.commandPreview];
  if (pref.model) {
    if (def.id === "codex" || def.id === "qoderclicn" || def.id === "qodercli") {
      parts.push(`-m ${pref.model}`);
    } else {
      parts.push(`--model ${pref.model}`);
    }
  }
  if (pref.effort && def.supportsEffort) {
    if (def.id === "codex") {
      parts.push(`-c model_reasoning_effort="${pref.effort}"`);
    } else if (def.id === "qoderclicn" || def.id === "qodercli") {
      parts.push(`--reasoning-effort ${pref.effort}`);
    } else if (def.id === "antigravity") {
      parts.push(`--effort ${pref.effort}`);
    }
  }
  return parts.join(" ");
}

export async function detectAgentStatus(
  def: AgentCliDefinition,
  preference?: AgentPreference,
  forceRefresh = false
): Promise<AgentCliStatus> {
  const resolvedPath = resolveAgentBinary(def.binary);
  const installed = Boolean(resolvedPath);
  const [version, modelsRes] = resolvedPath
    ? await Promise.all([
        readBinaryVersion(resolvedPath),
        loadModelsForAgent(def, resolvedPath, forceRefresh),
      ])
    : [undefined, { items: def.presetModels || [] }];
  const availableModels = modelsRes.items;
  const pref = normalizeAgentPreference(def, preference, availableModels);

  const currentGuide = def.installGuides[getCurrentAgentGuidePlatform()];

  return {
    id: def.id,
    name: def.name,
    description: def.description,
    binary: def.binary,
    commandPreview: buildCommandPreview(def, pref),
    installed,
    resolvedPath,
    version,
    installCommand: currentGuide.installCommand,
    loginCommand: currentGuide.loginCommand,
    installNote: currentGuide.installNote,
    installGuides: def.installGuides,
    docsUrl: def.docsUrl,
    availableModels,
    modelsHint: modelsRes.hint,
    supportedEfforts: def.supportedEfforts,
    supportsEffort: def.supportsEffort,
    preference: pref,
  };
}

export async function detectAllAgents(
  preferences?: Partial<Record<AgentCliId, AgentPreference>>,
  forceRefresh = false
): Promise<AgentCliStatus[]> {
  return Promise.all(
    AGENT_CLI_DEFINITIONS.map((def) =>
      detectAgentStatus(def, preferences?.[def.id], forceRefresh)
    )
  );
}

export function isAgentInstalled(agentId: AgentCliId | "" | undefined): boolean {
  if (!agentId) return false;
  const def = getAgentDefinition(agentId);
  if (!def) return false;
  return Boolean(resolveAgentBinary(def.binary));
}

function escapeAppleScriptString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function escapePosixSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * 唤起系统终端并自动执行指定代理的登录命令。
 */
export async function launchAgentTerminal(
  agentId: AgentCliId
): Promise<{ ok: boolean; command: string }> {
  const def = getAgentDefinition(agentId);
  if (!def) {
    throw new Error("不支持的 AI 代理类型");
  }

  const platform = getCurrentAgentGuidePlatform();
  const guide = def.installGuides[platform];
  const command = guide.loginCommand;

  if (process.platform === "win32") {
    const extraPath = getExtraSearchDirs().join(";");
    const psCommand = `$env:Path = "${extraPath};" + $env:Path; ${command}`;

    const child = spawn(
      process.env.ComSpec || "cmd.exe",
      ["/c", "start", `"PM Work - ${def.name}"`, "powershell.exe", "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", psCommand],
      { detached: true, stdio: "ignore", env: buildAgentEnv() }
    );
    child.unref();
    return { ok: true, command };
  }

  const extraPath = getExtraSearchDirs().join(":");
  const shellLine = `export PATH=${escapePosixSingleQuote(extraPath)}:"$PATH"; ${command}`;
  const appleScript = [
    'tell application "Terminal"',
    "  activate",
    `  do script "${escapeAppleScriptString(shellLine)}"`,
    "end tell",
  ].join("\n");

  await new Promise<void>((resolve, reject) => {
    execFile("osascript", ["-e", appleScript], { timeout: 10_000 }, (err) => {
      if (err) {
        reject(new Error(`无法自动打开系统终端：${err.message}`));
        return;
      }
      resolve();
    });
  });

  return { ok: true, command };
}
