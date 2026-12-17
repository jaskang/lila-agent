import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { PROTOCOL_VERSION } from "@lila/protocol";

export interface CoreConnectionInfo {
  wsUrl: string;
  token: string | null;
}

interface CoreRuntimeInfo {
  pid?: number;
  port?: number;
  protocolVersion?: number;
  entryPath?: string;
  entryMtimeMs?: number;
}

const DEFAULT_CORE_PORT = Number(process.env.LILA_CORE_PORT ?? 47890);

export function resolveCoreDataDir(): string {
  return (
    process.env.LILA_DATA_DIR ??
    (process.platform === "darwin"
      ? join(homedir(), "Library", "Application Support", "Lila")
      : process.platform === "win32"
        ? join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Lila")
        : join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "lila"))
  );
}

export function resolveTokenPath(): string {
  return join(resolveCoreDataDir(), "core-token");
}

function resolveRuntimeInfoPath(): string {
  return join(resolveCoreDataDir(), "core-runtime.json");
}

function readToken(): string | null {
  const tokenPath = resolveTokenPath();
  if (!existsSync(tokenPath)) return null;
  const token = readFileSync(tokenPath, "utf8").trim();
  return token.length >= 32 ? token : null;
}

function readRuntimeInfo(): CoreRuntimeInfo | null {
  const infoPath = resolveRuntimeInfoPath();
  if (!existsSync(infoPath)) return null;
  try {
    return JSON.parse(readFileSync(infoPath, "utf8")) as CoreRuntimeInfo;
  } catch {
    return null;
  }
}

function probePort(port: number, timeoutMs = 250): Promise<boolean> {
  return new Promise((done) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    let settled = false;
    const finish = (reachable: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      done(reachable);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

function resolveCoreEntry(): string | null {
  const candidates = [
    process.env.LILA_CORE_ENTRY,
    resolve(import.meta.dirname, "../../../core/dist/main.js"),
    resolve(process.cwd(), "packages/core/dist/main.js"),
    resolve(process.cwd(), "../core/dist/main.js"),
  ].filter((item): item is string => Boolean(item));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function isRunningCoreStale(
  info: CoreRuntimeInfo | null,
  coreEntry: string | null,
): boolean {
  if (!info) return false;
  if (info.protocolVersion !== PROTOCOL_VERSION) return true;
  if (coreEntry && existsSync(coreEntry) && info.entryMtimeMs !== undefined) {
    try {
      const currentMtime = statSync(coreEntry).mtimeMs;
      if (Math.abs(currentMtime - info.entryMtimeMs) > 10) {
        return true;
      }
    } catch {
      // ignore stat errors
    }
  }
  return false;
}

async function stopStaleCore(pid: number, port: number): Promise<boolean> {
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return !(await probePort(port));
  }

  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (!(await probePort(port, 150))) {
      return true;
    }
    await delay(100);
  }
  return false;
}

let inflightEnsure: Promise<CoreConnectionInfo> | null = null;

async function ensureCoreRunningImpl(port: number): Promise<CoreConnectionInfo> {
  const wsUrl = `ws://127.0.0.1:${port}`;
  const coreEntry = resolveCoreEntry();
  let alreadyListening = await probePort(port);

  if (alreadyListening) {
    const runtimeInfo = readRuntimeInfo();
    if (
      process.env.LILA_CORE_AUTOSTART !== "0" &&
      runtimeInfo?.pid &&
      isRunningCoreStale(runtimeInfo, coreEntry)
    ) {
      const stopped = await stopStaleCore(runtimeInfo.pid, port);
      if (stopped) {
        alreadyListening = false;
      }
    }
  }

  if (alreadyListening) {
    const token = readToken();
    if (token) {
      return { wsUrl, token };
    }
  }

  if (!alreadyListening && process.env.LILA_CORE_AUTOSTART !== "0" && coreEntry) {
    const child = spawn(process.execPath, [coreEntry], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        ...(process.env.LILA_WA_MCP_PATH ||
        !existsSync(join(process.resourcesPath, "bin", "wa-mcp"))
          ? {}
          : { LILA_WA_MCP_PATH: join(process.resourcesPath, "bin", "wa-mcp") }),
        LILA_CORE_PORT: String(port),
        NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? "1",
      },
    });
    child.unref();
  }

  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    const reachable = await probePort(port, 250);
    const token = readToken();
    if (reachable && token) {
      return { wsUrl, token };
    }
    await delay(150);
  }

  return {
    wsUrl,
    token: null,
  };
}

export function ensureCoreRunning(port = DEFAULT_CORE_PORT): Promise<CoreConnectionInfo> {
  if (!inflightEnsure) {
    inflightEnsure = ensureCoreRunningImpl(port).finally(() => {
      inflightEnsure = null;
    });
  }
  return inflightEnsure;
}
