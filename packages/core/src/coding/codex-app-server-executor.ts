import type { BotExecutorConfig } from "@lila/protocol";
import { collectGitDiffSummary, probeCliBinary } from "./command-guard.js";
import type {
  CodingApprovalDecision,
  CodingApprovalRequest,
  CodingExecutionResult,
  CodingExecutor,
  CodingExecutorAvailability,
  CodingStepEvent,
  CodingTaskBrief,
} from "./executor.js";
import { JsonRpcStdioClient } from "./json-rpc-stdio.js";

interface ActiveCodexSession {
  rpc: JsonRpcStdioClient;
  threadId: string;
  turnId: string | null;
}

export class CodexAppServerExecutor implements CodingExecutor {
  constructor(private readonly onQuotaChanged?: () => void) {}

  readonly kind = "codex_app_server" as const;
  private readonly activeSessions = new Map<string, ActiveCodexSession>();

  async checkAvailability(
    config?: BotExecutorConfig,
  ): Promise<CodingExecutorAvailability> {
    const bin = config?.binaryPath?.trim() || "codex";
    const probe = await probeCliBinary(bin, ["--version"]);
    if (!probe.available) {
      return {
        available: false,
        reason: "未检测到本机 codex CLI（请先安装 OpenAI Codex CLI 并完成登录）",
      };
    }
    return {
      available: true,
      binaryPath: probe.binaryPath,
      version: probe.version,
    };
  }

  async steer(taskId: string, instruction: string): Promise<void> {
    const active = this.activeSessions.get(taskId);
    if (!active || !active.turnId) return;
    await active.rpc.request("turn/steer", {
      threadId: active.threadId,
      expectedTurnId: active.turnId,
      input: [{ type: "text", text: instruction }],
    });
  }

  async runTask(
    brief: CodingTaskBrief,
    callbacks: {
      onStep: (event: CodingStepEvent) => void;
      requestApproval: (
        req: CodingApprovalRequest,
      ) => Promise<CodingApprovalDecision>;
      signal: AbortSignal;
    },
  ): Promise<CodingExecutionResult> {
    const binary = brief.executorConfig?.binaryPath?.trim() || "codex";
    const args: string[] = ["app-server"];
    if (brief.executorConfig?.extraArgs?.length) {
      const safeExtra = brief.executorConfig.extraArgs.filter(
        (flag) => !flag.includes("dangerously"),
      );
      args.push(...safeExtra);
    }

    let accumulatedText = "";
    let resolveTurn!: () => void;
    let rejectTurn!: (err: Error) => void;
    const turnDone = new Promise<void>((res, rej) => {
      resolveTurn = res;
      rejectTurn = rej;
    });

    const rpc = new JsonRpcStdioClient({
      command: binary,
      args,
      cwd: brief.workspaceDir,
      onNotification: (method, params) => {
        if (method === "account/rateLimits/updated") {
          this.onQuotaChanged?.();
        } else if (method === "item/agentMessage/delta") {
          const delta = typeof params.delta === "string" ? params.delta : "";
          accumulatedText += delta;
        } else if (method === "item/reasoning/summaryTextDelta") {
          const delta = typeof params.delta === "string" ? params.delta : "";
          if (delta.trim()) {
            callbacks.onStep({
              type: "thought",
              summary: delta.trim().slice(0, 160),
            });
          }
        } else if (method === "item/started" || method === "item/completed") {
          const item = (params.item ?? {}) as Record<string, unknown>;
          const itemType = String(item.type ?? "step");
          if (itemType === "commandExecution" || itemType === "fileChange") {
            const label =
              typeof item.command === "string"
                ? `命令：${item.command}`
                : itemType === "fileChange"
                  ? "代码文件变更"
                  : itemType;
            callbacks.onStep({
              type: method === "item/completed" ? "tool_result" : "tool_call",
              summary: label,
              payload: item,
            });
          }
        } else if (method === "turn/completed") {
          const turn = (params.turn ?? {}) as Record<string, unknown>;
          if (turn.status === "failed") {
            const errObj = turn.error as { message?: string } | undefined;
            rejectTurn(new Error(errObj?.message || "Codex 任务执行失败"));
          } else {
            resolveTurn();
          }
        }
      },
      onServerRequest: async (method, params) => {
        if (
          method === "item/commandExecution/requestApproval" ||
          method === "item/fileChange/requestApproval" ||
          method === "execCommandApproval" ||
          method === "applyPatchApproval"
        ) {
          const command =
            typeof params.command === "string"
              ? params.command
              : Array.isArray(params.command)
                ? params.command.join(" ")
                : undefined;
          const reason =
            typeof params.reason === "string"
              ? params.reason
              : method.includes("file") || method.includes("Patch")
                ? "Codex 请求文件修改授权"
                : "Codex 请求命令执行授权";

          callbacks.onStep({
            type: "progress",
            summary: `等待用户审批（codex）：${command ?? reason}`,
          });

          const decision = await callbacks.requestApproval({
            title: reason,
            summary: command ? `执行命令：${command}` : reason,
            command,
            warning: "由 Codex app-server 发起的权限确认请求，请审阅后决定。",
          });

          return {
            decision: decision.approved ? "accept" : "decline",
          };
        }
        return {};
      },
    });

    const onAbort = () => {
      const active = this.activeSessions.get(brief.taskId);
      if (active?.turnId) {
        void rpc
          .request("turn/interrupt", {
            threadId: active.threadId,
            turnId: active.turnId,
          })
          .catch(() => undefined);
      }
      rpc.close();
      rejectTurn(new Error("任务已被用户取消"));
    };
    callbacks.signal.addEventListener("abort", onAbort, { once: true });

    try {
      callbacks.onStep({
        type: "progress",
        summary: `正在启动 codex app-server 会话（${brief.workspaceDir}）`,
      });

      await rpc.request("initialize", {
        clientInfo: { name: "lila-core", version: "0.2.0" },
        capabilities: { experimentalApi: false },
      });
      rpc.notify("initialized", {});

      const sandboxMode = brief.executorConfig?.sandboxMode ?? "workspace-write";
      let threadId: string;

      if (brief.resumeSessionId) {
        try {
          const resumed = await rpc.request<{ thread: { id: string } }>(
            "thread/resume",
            {
              threadId: brief.resumeSessionId,
              cwd: brief.workspaceDir,
              sandbox: sandboxMode,
              approvalPolicy: "on-request",
            },
          );
          threadId = resumed.thread.id;
        } catch {
          const started = await rpc.request<{ thread: { id: string } }>(
            "thread/start",
            {
              cwd: brief.workspaceDir,
              sandbox: sandboxMode,
              approvalPolicy: "on-request",
              model: brief.executorConfig?.model ?? undefined,
            },
          );
          threadId = started.thread.id;
        }
      } else {
        const started = await rpc.request<{ thread: { id: string } }>(
          "thread/start",
          {
            cwd: brief.workspaceDir,
            sandbox: sandboxMode,
            approvalPolicy: "on-request",
            model: brief.executorConfig?.model ?? undefined,
          },
        );
        threadId = started.thread.id;
      }

      const activeState: ActiveCodexSession = {
        rpc,
        threadId,
        turnId: null,
      };
      this.activeSessions.set(brief.taskId, activeState);

      const promptText = [
        `任务目标：${brief.objective}`,
        brief.contextSummary ? `空间背景：\n${brief.contextSummary}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const turnStartRes = await rpc.request<{ turn: { id: string } }>(
        "turn/start",
        {
          threadId,
          input: [{ type: "text", text: promptText }],
        },
      );
      activeState.turnId = turnStartRes.turn?.id ?? null;

      await turnDone;

      const diff = await collectGitDiffSummary(brief.workspaceDir);
      return {
        summary: accumulatedText.trim() || "Codex 工程师已完成任务执行。",
        changedFiles: diff.changedFiles,
        diffText: diff.diffText,
        externalSessionId: threadId,
      };
    } finally {
      callbacks.signal.removeEventListener("abort", onAbort);
      this.activeSessions.delete(brief.taskId);
      rpc.close();
    }
  }
}
