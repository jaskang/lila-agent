import { execFile, spawn } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve as resolvePath } from "node:path";
import { SandboxManager } from "@anthropic-ai/sandbox-runtime";

export interface CommandClassification {
  action: "allow_sandboxed" | "require_approval";
  reason?: string;
  warning?: string;
}

const HIGH_RISK_PATTERNS: Array<{
  pattern: RegExp;
  reason: string;
  warning: string;
}> = [
  {
    pattern: /\bgit\s+push\b/i,
    reason: "推送代码到远程仓库（git push）",
    warning: "将修改远程 Git 仓库分支，请确认分支与变更内容。",
  },
  {
    pattern: /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|branch\s+-D|remote\s+(add|set-url|remove))\b/i,
    reason: "高风险 Git 操作",
    warning: "可能导致未提交代码丢失或远程配置变更。",
  },
  {
    pattern: /\bgh\s+(pr|issue)\s+(create|merge|close|reopen|comment|edit|review)\b/i,
    reason: "GitHub 外部写操作（gh CLI）",
    warning: "将对外在 GitHub 上创建或修改 PR / Issue / 评论。",
  },
  {
    pattern: /\bgh\s+(release|repo\s+(create|delete|edit|fork))\b/i,
    reason: "GitHub 仓库/发布写操作（gh CLI）",
    warning: "将修改远程 GitHub 仓库或发布版本。",
  },
  {
    pattern: /\bgh\s+api\b.*\s(-X|--method)\s*(POST|PUT|PATCH|DELETE)\b/i,
    reason: "GitHub API 写入调用（gh api）",
    warning: "将向 GitHub API 发起写操作请求。",
  },
  {
    pattern: /\b(sudo|su|chmod\s+777|chown|mkfs|dd\s+if=|shutdown|reboot)\b/i,
    reason: "系统级高权限命令",
    warning: "该命令涉及系统权限变更，存在高风险。",
  },
  {
    pattern: /\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~|\$HOME|\.\.)/i,
    reason: "高风险递归删除命令",
    warning: "该命令可能删除工作区外的目录或重要文件。",
  },
  {
    pattern: /(~\/\.ssh|~\/\.aws|~\/\.gnupg|\/etc\/passwd|Keychain|security\s+find-generic-password)/i,
    reason: "访问敏感凭据或系统密钥路径",
    warning: "禁止静默读取本机 SSH 密钥、云凭据或系统钥匙串。",
  },
  {
    pattern: /\b(npm|pnpm|yarn)\s+publish\b/i,
    reason: "对外发布软件包",
    warning: "将向包注册中心发布新版本，发布后不可撤回。",
  },
  {
    pattern: /\b(curl|wget)\b.*\|\s*(sh|bash|zsh)\b/i,
    reason: "下载并直接执行远程脚本",
    warning: "远程脚本执行存在安全风险，必须人工审阅。",
  },
];

const SAFE_SANDBOX_PREFIXES: RegExp[] = [
  /^(ls|pwd|cat|head|tail|wc|echo|printf|grep|rg|ag|find|fd|tree|stat|file|which|env|uname|date|sort|uniq|cut|awk|sed|diff|mkdir|touch|cp|mv)\b/,
  /^git\s+(status|diff|log|show|branch|rev-parse|ls-files|blame|grep|checkout|switch|add|commit|stash)\b/,
  /^gh\s+(pr|issue|run)\s+(view|list|status|diff|checks)\b/,
  /^gh\s+auth\s+status\b/,
  /^(pnpm|npm|yarn|bun|npx|node|tsx|tsc|vitest|jest|mocha|pytest|python3?|go|cargo|rustc|make|cmake|oxlint|eslint|biome|prettier)\b/,
];

export function classifyShellCommand(command: string): CommandClassification {
  const trimmed = command.trim();
  if (!trimmed) {
    return { action: "allow_sandboxed" };
  }

  for (const rule of HIGH_RISK_PATTERNS) {
    if (rule.pattern.test(trimmed)) {
      return {
        action: "require_approval",
        reason: rule.reason,
        warning: rule.warning,
      };
    }
  }

  // Split chained segments on && / || / ; and ensure every segment is safe
  const segments = trimmed
    .split(/(?:&&|\|\||;)/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const segment of segments) {
    // Strip leading env assignments like NODE_ENV=test
    const cleaned = segment.replace(/^(?:[A-Z_][A-Z0-9_]*=\S+\s+)+/, "");
    const allowed = SAFE_SANDBOX_PREFIXES.some((rx) => rx.test(cleaned));
    if (!allowed) {
      return {
        action: "require_approval",
        reason: "非常规或未知本地终端命令",
        warning: "该命令不在工作区默认只读/构建测试白名单内，请确认后执行。",
      };
    }
  }

  return { action: "allow_sandboxed" };
}

export function isPathInsideRoots(targetPath: string, roots: string[]): boolean {
  const resolvedTarget = resolvePath(targetPath);
  return roots.some((root) => {
    const resolvedRoot = resolvePath(root);
    const rel = relative(resolvedRoot, resolvedTarget);
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  });
}

let sandboxInitialized = false;

async function tryWrapWithOsSandbox(
  command: string,
  workspaceDir: string,
  additionalDirs: string[] = [],
  signal?: AbortSignal,
): Promise<string> {
  if (process.env.LILA_DISABLE_OS_SANDBOX === "1") {
    return command;
  }
  try {
    if (!SandboxManager.isSupportedPlatform()) {
      return command;
    }
    const home = homedir();
    const runtimeConfig = {
      network: {
        allowedDomains: [],
        deniedDomains: [],
      },
      filesystem: {
        denyRead: [
          resolvePath(home, ".ssh"),
          resolvePath(home, ".aws"),
          resolvePath(home, ".gnupg"),
        ],
        allowWrite: [
          resolvePath(workspaceDir),
          ...additionalDirs.map((d) => resolvePath(d)),
          "/tmp",
          "/private/tmp",
        ],
        denyWrite: [],
      },
    };
    if (!sandboxInitialized) {
      await SandboxManager.initialize(runtimeConfig);
      sandboxInitialized = true;
    }
    return await SandboxManager.wrapWithSandbox(
      command,
      undefined,
      runtimeConfig,
      signal,
    );
  } catch {
    // Gracefully fall back to workspace-scoped shell if OS sandbox cannot init
    return command;
  }
}

export interface CommandRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  sandboxed: boolean;
}

export async function executeWorkspaceCommand(params: {
  command: string;
  cwd: string;
  additionalDirs?: string[];
  timeoutMs?: number;
  signal?: AbortSignal;
  useSandbox?: boolean;
  onChunk?: (chunk: Buffer) => void;
}): Promise<CommandRunResult> {
  const useSandbox = params.useSandbox !== false;
  const wrapped = useSandbox
    ? await tryWrapWithOsSandbox(
        params.command,
        params.cwd,
        params.additionalDirs,
        params.signal,
      )
    : params.command;
  const sandboxed = wrapped !== params.command;

  return new Promise<CommandRunResult>((resolve, reject) => {
    const child = spawn("/bin/sh", ["-lc", wrapped], {
      cwd: params.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer =
      params.timeoutMs && params.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill("SIGTERM");
          }, params.timeoutMs)
        : null;

    const onAbort = () => {
      child.kill("SIGTERM");
    };
    if (params.signal) {
      if (params.signal.aborted) {
        child.kill("SIGTERM");
      } else {
        params.signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    child.stdout?.on("data", (buf: Buffer) => {
      stdout += buf.toString("utf8");
      params.onChunk?.(buf);
    });
    child.stderr?.on("data", (buf: Buffer) => {
      stderr += buf.toString("utf8");
      params.onChunk?.(buf);
    });

    child.once("error", (err) => {
      if (timer) clearTimeout(timer);
      params.signal?.removeEventListener("abort", onAbort);
      reject(err);
    });

    child.once("close", (code) => {
      if (timer) clearTimeout(timer);
      params.signal?.removeEventListener("abort", onAbort);
      if (timedOut) {
        stderr += "\n[命令执行超时已中止]";
      }
      resolve({
        exitCode: code,
        stdout,
        stderr,
        sandboxed,
      });
    });
  });
}

export interface GitDiffSummary {
  changedFiles: string[];
  diffText?: string;
  addedLines: number;
  deletedLines: number;
}

function runExecFile(
  bin: string,
  args: string[],
  cwd?: string,
  timeoutMs = 5000,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      { cwd, timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          stdout: stdout.trim(),
          stderr: stderr.trim(),
        });
      },
    );
  });
}

export async function collectGitDiffSummary(
  workspaceDir: string,
): Promise<GitDiffSummary> {
  const statusRes = await runExecFile("git", ["status", "--porcelain"], workspaceDir);
  if (!statusRes.ok) {
    return { changedFiles: [], addedLines: 0, deletedLines: 0 };
  }

  const changedFiles = statusRes.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.slice(2).trim());

  if (changedFiles.length === 0) {
    return { changedFiles: [], addedLines: 0, deletedLines: 0 };
  }

  const diffRes = await runExecFile("git", ["diff", "--no-color"], workspaceDir);
  const rawDiff = diffRes.ok ? diffRes.stdout : "";
  let addedLines = 0;
  let deletedLines = 0;
  for (const line of rawDiff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) addedLines += 1;
    if (line.startsWith("-") && !line.startsWith("---")) deletedLines += 1;
  }

  return {
    changedFiles,
    diffText: rawDiff.length > 0 ? rawDiff.slice(0, 32000) : undefined,
    addedLines,
    deletedLines,
  };
}

export async function probeCliBinary(
  binary: string,
  versionArgs: string[] = ["--version"],
): Promise<{
  available: boolean;
  binaryPath?: string;
  version?: string;
  reason?: string;
}> {
  const whichBin = process.platform === "win32" ? "where" : "which";
  const pathRes = await runExecFile(whichBin, [binary]);
  const resolvedBin = pathRes.ok
    ? pathRes.stdout.split("\n")[0]?.trim()
    : undefined;

  const target = resolvedBin || binary;
  const verRes = await runExecFile(target, versionArgs);
  if (!verRes.ok) {
    return {
      available: false,
      binaryPath: resolvedBin,
      reason: `未检测到可用的 ${binary} CLI`,
    };
  }

  return {
    available: true,
    binaryPath: resolvedBin ?? binary,
    version: verRes.stdout.split("\n")[0]?.trim(),
  };
}

let cachedGhStatus: { available: boolean; checkedAt: number } | null = null;
const GH_CACHE_TTL_MS = 60_000;

export async function checkGhCliAvailable(forceRefresh = false): Promise<boolean> {
  if (
    !forceRefresh &&
    cachedGhStatus &&
    Date.now() - cachedGhStatus.checkedAt < GH_CACHE_TTL_MS
  ) {
    return cachedGhStatus.available;
  }
  const ver = await probeCliBinary("gh", ["--version"]);
  if (!ver.available) {
    cachedGhStatus = { available: false, checkedAt: Date.now() };
    return false;
  }
  const auth = await runExecFile("gh", ["auth", "status"]);
  cachedGhStatus = { available: auth.ok, checkedAt: Date.now() };
  return auth.ok;
}
