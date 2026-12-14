import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";

export interface JsonRpcMessage {
  jsonrpc?: "2.0";
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
}

export interface JsonRpcStdioOptions {
  command: string;
  args: string[];
  cwd: string;
  env?: NodeJS.ProcessEnv;
  onNotification?: (method: string, params: Record<string, unknown>) => void;
  onServerRequest?: (
    method: string,
    params: Record<string, unknown>,
  ) => Promise<unknown>;
  onStderr?: (line: string) => void;
}

export class JsonRpcStdioClient {
  private readonly child: ChildProcess;
  private readonly pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void }
  >();
  private nextId = 1;
  private closed = false;
  private stderrTail = "";

  constructor(options: JsonRpcStdioOptions) {
    this.child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    if (this.child.stdout) {
      const rl = createInterface({ input: this.child.stdout });
      rl.on("line", (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let msg: JsonRpcMessage;
        try {
          msg = JSON.parse(trimmed) as JsonRpcMessage;
        } catch {
          return;
        }
        this.handleMessage(msg, options);
      });
    }

    if (this.child.stderr) {
      const rlErr = createInterface({ input: this.child.stderr });
      rlErr.on("line", (line) => {
        this.stderrTail = `${this.stderrTail}\n${line}`.slice(-2000);
        options.onStderr?.(line);
      });
    }

    // A CLI may exit before reading the initialize frame (e.g. an older Codex).
    this.child.stdin?.on("error", (err) => this.rejectAll(err));

    this.child.once("error", (err) => {
      this.rejectAll(err);
    });

    this.child.once("close", (code, signal) => {
      this.closed = true;
      const reason = this.stderrTail.trim()
        ? `子进程退出（code=${code}, signal=${signal}）：${this.stderrTail.trim()}`
        : `子进程退出（code=${code}, signal=${signal}）`;
      this.rejectAll(new Error(reason));
    });
  }

  request<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = 120000,
  ): Promise<T> {
    if (this.closed || !this.child.stdin || this.child.stdin.destroyed) {
      return Promise.reject(new Error("JSON-RPC stdio 通道已关闭"));
    }

    const id = this.nextId++;
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    });

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`JSON-RPC 请求超时：${method}`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val as T);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });

      this.child.stdin?.write(`${payload}\n`);
    });
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    if (this.closed || !this.child.stdin || this.child.stdin.destroyed) {
      return;
    }
    const payload = JSON.stringify({
      jsonrpc: "2.0",
      method,
      params,
    });
    this.child.stdin.write(`${payload}\n`);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.child.stdin?.end();
    } catch {
      // ignore
    }
    if (!this.child.killed) {
      this.child.kill("SIGTERM");
    }
  }

  private handleMessage(msg: JsonRpcMessage, options: JsonRpcStdioOptions): void {
    // Response to our request
    if (msg.id !== undefined && msg.method === undefined) {
      const numericId = Number(msg.id);
      const entry = this.pending.get(numericId);
      if (!entry) return;
      this.pending.delete(numericId);
      if (msg.error) {
        entry.reject(
          new Error(msg.error.message || `JSON-RPC error ${msg.error.code ?? ""}`),
        );
      } else {
        entry.resolve(msg.result);
      }
      return;
    }

    // Server -> Client reverse request
    if (msg.id !== undefined && msg.method) {
      const params = msg.params ?? {};
      const handler = options.onServerRequest;
      if (!handler) {
        this.writeFrame({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Unhandled request: ${msg.method}` },
        });
        return;
      }
      void handler(msg.method, params)
        .then((result) => {
          this.writeFrame({
            jsonrpc: "2.0",
            id: msg.id,
            result: result ?? {},
          });
        })
        .catch((err) => {
          this.writeFrame({
            jsonrpc: "2.0",
            id: msg.id,
            error: {
              code: -32000,
              message: err instanceof Error ? err.message : String(err),
            },
          });
        });
      return;
    }

    // Server -> Client notification
    if (msg.method) {
      options.onNotification?.(msg.method, msg.params ?? {});
    }
  }

  private writeFrame(frame: Record<string, unknown>): void {
    if (this.closed || !this.child.stdin || this.child.stdin.destroyed) return;
    this.child.stdin.write(`${JSON.stringify(frame)}\n`);
  }

  private rejectAll(error: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      this.pending.delete(id);
      entry.reject(error);
    }
  }
}
