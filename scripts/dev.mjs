import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dataDir = resolve(root, process.env.LILA_DATA_DIR ?? ".lila-dev");
const port = Number(process.env.LILA_CORE_PORT ?? 47891);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("[lila-dev] LILA_CORE_PORT 必须是 1–65535 之间的整数");
  process.exit(1);
}

const probe = createServer();
try {
  await new Promise((ready, reject) => {
    probe.once("error", reject);
    probe.listen(port, "127.0.0.1", ready);
  });
  await new Promise((closed) => probe.close(closed));
} catch (error) {
  console.error(
    error.code === "EADDRINUSE"
      ? `[lila-dev] 端口 ${port} 已被占用。关闭占用该端口的开发实例，或通过 LILA_CORE_PORT 指定其他端口。`
      : `[lila-dev] 无法使用端口 ${port}：${error.message}`,
  );
  process.exit(1);
}

const pnpm = process.env.npm_execpath;
const runWithNode = Boolean(pnpm && /\.[cm]?js$/i.test(pnpm));

function spawnPnpm(args, extraEnv = {}) {
  const command = runWithNode ? process.execPath : (pnpm ?? "pnpm");
  const commandArgs = runWithNode ? [pnpm, ...args] : args;
  return spawn(command, commandArgs, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
}

function runPnpmBuild(args) {
  return new Promise((resolvePromise) => {
    const proc = spawnPnpm(args);
    proc.on("error", (err) => {
      console.error(`[lila-dev] 执行构建命令失败：${err.message}`);
      resolvePromise(false);
    });
    proc.on("exit", (code) => {
      resolvePromise(code === 0);
    });
  });
}

const sharedEnv = {
  LILA_DATA_DIR: dataDir,
  LILA_DEV_PROFILE: resolve(dataDir, "electron"),
  LILA_SECRET_STORE: process.env.LILA_SECRET_STORE ?? "file",
  LILA_CORE_PORT: String(port),
  LILA_CORE_AUTOSTART: "0",
  NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? "1",
};

let buildVersion = 0;
let shuttingDown = false;
let coreProcess = null;
let desktopProcess = null;
const watchers = [];

async function buildTargets(scope) {
  const start = Date.now();
  const steps =
    scope === "protocol"
      ? [
          ["--filter", "@lila/protocol", "build"],
          ["--filter", "@lila/plugins", "build"],
          ["--filter", "@lila/core", "build"],
        ]
      : scope === "plugins"
        ? [
            ["--filter", "@lila/plugins", "build"],
            ["--filter", "@lila/core", "build"],
          ]
        : [["--filter", "@lila/core", "build"]];

  for (const stepArgs of steps) {
    const ok = await runPnpmBuild(stepArgs);
    if (!ok) {
      return { ok: false, elapsedMs: Date.now() - start };
    }
  }
  buildVersion += 1;
  return { ok: true, elapsedMs: Date.now() - start, version: buildVersion };
}

function stopCore() {
  return new Promise((resolvePromise) => {
    if (!coreProcess || coreProcess.exitCode !== null) {
      coreProcess = null;
      resolvePromise();
      return;
    }
    const proc = coreProcess;
    const forceTimer = setTimeout(() => {
      if (proc.exitCode === null) proc.kill("SIGKILL");
    }, 3000);
    proc.once("exit", () => {
      clearTimeout(forceTimer);
      if (coreProcess === proc) coreProcess = null;
      resolvePromise();
    });
    proc.kill("SIGTERM");
  });
}

function startCore() {
  const proc = spawn(process.execPath, [resolve(root, "packages/core/dist/main.js")], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...sharedEnv },
  });
  coreProcess = proc;
  proc.on("exit", (code, signal) => {
    if (coreProcess === proc) coreProcess = null;
    if (!shuttingDown && code && code !== 0 && signal !== "SIGTERM") {
      console.error(`[lila-dev] Core 异常退出（code=${code}），保存任意 Core 文件将触发重建重启`);
    }
  });
}

console.log(`[lila-dev] 初始构建 protocol / plugins / core…`);
const initial = await buildTargets("protocol");
if (!initial.ok) {
  console.error("[lila-dev] 初始构建失败，请修复编译错误后重试。");
  process.exit(1);
}
console.log(
  `[lila-dev] Core 127.0.0.1:${port}（构建 #${initial.version}，耗时 ${initial.elapsedMs}ms），数据目录 ${dataDir}`,
);

startCore();

desktopProcess = spawnPnpm(["--filter", "@lila/desktop", "dev"], sharedEnv);
desktopProcess.on("exit", async (code) => {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const w of watchers) w.close();
  await stopCore();
  process.exit(code ?? 0);
});

const SCOPE_RANK = { core: 1, plugins: 2, protocol: 3 };
let pendingScope = null;
let building = false;
let debounceTimer = null;

async function flushRebuild() {
  if (building || !pendingScope || shuttingDown) return;
  const scope = pendingScope;
  pendingScope = null;
  building = true;
  console.log(`[lila-dev] 检测到 ${scope} 源码变更，开始增量构建…`);
  const res = await buildTargets(scope);
  building = false;

  if (shuttingDown) return;

  if (res.ok) {
    await stopCore();
    startCore();
    console.log(
      `[lila-dev] Core 已重启至构建 #${res.version}（耗时 ${res.elapsedMs}ms）`,
    );
  } else {
    console.error(
      `[lila-dev] 增量构建失败（耗时 ${res.elapsedMs}ms），继续保留当前构建 #${buildVersion} 运行，修复后保存将自动重试。`,
    );
  }

  if (pendingScope) {
    void flushRebuild();
  }
}

function scheduleRebuild(scope) {
  if (!pendingScope || SCOPE_RANK[scope] > SCOPE_RANK[pendingScope]) {
    pendingScope = scope;
  }
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void flushRebuild();
  }, 220);
}

const watchSpecs = [
  { scope: "protocol", dir: resolve(root, "packages/protocol/src") },
  { scope: "plugins", dir: resolve(root, "packages/plugins/src") },
  { scope: "core", dir: resolve(root, "packages/core/src") },
];

for (const spec of watchSpecs) {
  try {
    const watcher = watch(spec.dir, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      const name = String(filename);
      if (!/\.(ts|tsx|json)$/i.test(name) || /\.test\.ts$/i.test(name)) return;
      scheduleRebuild(spec.scope);
    });
    watchers.push(watcher);
  } catch (err) {
    console.warn(`[lila-dev] 无法监听 ${spec.dir}：${err.message}`);
  }
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (debounceTimer) clearTimeout(debounceTimer);
  for (const w of watchers) w.close();
  desktopProcess?.kill(signal);
  await stopCore();
  process.exit(signal === "SIGINT" ? 130 : 0);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    void shutdown(signal);
  });
}
