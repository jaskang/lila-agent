import { fork, type ChildProcess } from "node:child_process";
import type {
  ParentToWorkerMessage,
  WorkerToParentMessage,
} from "@lila/plugins";

export interface IsolatedPluginWorkerOptions {
  workerEntryPath: string;
  accountId: string;
  authDir: string;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
  baseRestartDelayMs?: number;
  maxRestartDelayMs?: number;
  onMessage: (msg: WorkerToParentMessage) => void;
  onRestartScheduled?: (attempt: number, delayMs: number, reason: string) => void;
}

/**
 * Supervises an isolated Node child process for long-lived stream plugins
 * (e.g. personal WhatsApp via Baileys) with IPC heartbeat keepalive and
 * exponential backoff auto-restart so worker crashes never bring down Core.
 */
export class IsolatedPluginWorker {
  private readonly options: Required<
    Pick<
      IsolatedPluginWorkerOptions,
      | "workerEntryPath"
      | "accountId"
      | "authDir"
      | "heartbeatIntervalMs"
      | "heartbeatTimeoutMs"
      | "baseRestartDelayMs"
      | "maxRestartDelayMs"
    >
  > &
    Pick<IsolatedPluginWorkerOptions, "onMessage" | "onRestartScheduled">;

  private child: ChildProcess | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPongAt = 0;
  private stopped = true;
  private restartAttempt = 0;
  private rpcSeq = 0;
  private readonly pendingRpcs = new Map<
    string,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  constructor(options: IsolatedPluginWorkerOptions) {
    this.options = {
      heartbeatIntervalMs: 15_000,
      heartbeatTimeoutMs: 45_000,
      baseRestartDelayMs: 1_500,
      maxRestartDelayMs: 30_000,
      ...options,
    };
  }

  start(): void {
    this.stopped = false;
    this.restartAttempt = 0;
    this.spawnWorker();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.clearTimers();
    this.rejectAllRpcs(new Error("插件子进程已停止"));

    const child = this.child;
    this.child = null;
    if (!child) return;

    try {
      if (child.connected) {
        child.send({ type: "stop" } satisfies ParentToWorkerMessage);
      }
    } catch {
      // ignore
    }

    await new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.killed) {
        resolve();
        return;
      }
      const killTimer = setTimeout(() => {
        if (!child.killed) child.kill("SIGKILL");
        resolve();
      }, 1500);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }

  isRunning(): boolean {
    return Boolean(this.child && this.child.connected && !this.stopped);
  }

  rpc<T = unknown>(
    method: Extract<ParentToWorkerMessage, { type: "rpc" }>["method"],
    params?: Record<string, unknown>,
    timeoutMs = 20_000,
  ): Promise<T> {
    if (!this.child || !this.child.connected) {
      return Promise.reject(new Error("WhatsApp 长连接子进程未运行"));
    }

    const reqId = `ipc-${Date.now()}-${++this.rpcSeq}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpcs.delete(reqId);
        reject(new Error(`插件子进程 IPC 超时：${method}`));
      }, timeoutMs);

      this.pendingRpcs.set(reqId, {
        resolve: (val) => resolve(val as T),
        reject,
        timer,
      });

      this.child?.send({
        type: "rpc",
        reqId,
        method,
        params,
      } satisfies ParentToWorkerMessage);
    });
  }

  private spawnWorker(): void {
    if (this.stopped) return;
    this.clearTimers();

    const child = fork(this.options.workerEntryPath, [], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
      },
    });
    this.child = child;
    this.lastPongAt = Date.now();

    child.on("message", (raw: WorkerToParentMessage) => {
      if (this.child !== child || !raw || typeof raw !== "object") return;

      if (raw.type === "ready") {
        this.lastPongAt = Date.now();
        this.restartAttempt = 0;
        child.send({
          type: "start",
          accountId: this.options.accountId,
          authDir: this.options.authDir,
        } satisfies ParentToWorkerMessage);
        return;
      }

      if (raw.type === "pong") {
        this.lastPongAt = Date.now();
        return;
      }

      if (raw.type === "rpc_response") {
        const entry = this.pendingRpcs.get(raw.reqId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pendingRpcs.delete(raw.reqId);
        if (raw.ok) {
          entry.resolve(raw.data);
        } else {
          entry.reject(new Error(raw.error || "插件子进程执行失败"));
        }
        return;
      }

      this.options.onMessage(raw);
    });

    child.once("exit", (code, signal) => {
      if (this.child !== child) return;
      this.child = null;
      this.clearTimers();
      this.rejectAllRpcs(
        new Error(`插件子进程异常退出（code=${code}, signal=${signal}）`),
      );
      if (!this.stopped) {
        this.scheduleRestart(`exit code=${code} signal=${signal}`);
      }
    });

    child.once("error", (err) => {
      if (this.child !== child) return;
      this.rejectAllRpcs(err);
    });

    this.heartbeatTimer = setInterval(() => {
      if (this.child !== child || this.stopped) return;
      const elapsed = Date.now() - this.lastPongAt;
      if (elapsed > this.options.heartbeatTimeoutMs) {
        child.kill("SIGKILL");
        return;
      }
      if (child.connected) {
        child.send({ type: "ping", ts: Date.now() } satisfies ParentToWorkerMessage);
      }
    }, this.options.heartbeatIntervalMs);
  }

  private scheduleRestart(reason: string): void {
    if (this.stopped) return;
    const delayMs = Math.min(
      this.options.maxRestartDelayMs,
      this.options.baseRestartDelayMs * 2 ** this.restartAttempt,
    );
    this.restartAttempt += 1;
    this.options.onRestartScheduled?.(this.restartAttempt, delayMs, reason);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.spawnWorker();
    }, delayMs);
  }

  private clearTimers(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private rejectAllRpcs(err: Error): void {
    for (const [reqId, entry] of this.pendingRpcs.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pendingRpcs.delete(reqId);
    }
  }
}
