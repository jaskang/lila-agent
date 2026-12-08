import { spawn } from "node:child_process";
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
const args = ["--parallel", "--filter", "@lila/core", "--filter", "@lila/desktop", "dev"];
const runWithNode = pnpm && /\.[cm]?js$/i.test(pnpm);
const command = runWithNode ? process.execPath : (pnpm ?? "pnpm");
const commandArgs = runWithNode ? [pnpm, ...args] : args;

console.log(`[lila-dev] Core 127.0.0.1:${port}，数据目录 ${dataDir}`);
const child = spawn(command, commandArgs, {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    LILA_DATA_DIR: dataDir,
    LILA_DEV_PROFILE: resolve(dataDir, "electron"),
    LILA_SECRET_STORE: process.env.LILA_SECRET_STORE ?? "file",
    LILA_CORE_PORT: String(port),
    LILA_CORE_AUTOSTART: "0",
  },
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", (error) => {
  console.error(`[lila-dev] 无法启动 pnpm：${error.message}`);
  process.exitCode = 1;
});
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
});
