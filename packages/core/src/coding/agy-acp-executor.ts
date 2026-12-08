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

interface ActiveAcpSession {
  rpc: JsonRpcStdioClient;
  sessionId: string;
  queuedSteers: string[];
}

export class AgyAcpExecutor implements CodingExecutor {
  readonly kind = "agy_acp" as const;
  private readonly activeSessions = new Map<string, ActiveAcpSession>();

  async checkAvailability(
    config?: BotExecutorConfig,
  ): Promise<CodingExecutorAvailability> {
    const bin = config?.binaryPath?.trim() || "agy";
    const probe = await probeCliBinary(bin, ["--version"]);
    if (!probe.available) {
      return {
        available: false,
        reason: "未检测到本机 agy CLI（请先安装 Antigravity CLI 并执行 agy acp --login）",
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
    if (!active) return;
    active.queuedSteers.push(instruction);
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
    const binary = brief.executorConfig?.binaryPath?.trim() || "agy";
    const args: string[] = [
      "acp",
      "--stdio",
      "--sandbox",
      "--add-dir",
      brief.workspaceDir,
    ];
    for (const dir of brief.additionalDirs ?? []) {
      args.push("--add-dir", dir);
    }
    if (brief.executorConfig?.extraArgs?.length) {
      const safeExtra = brief.executorConfig.extraArgs.filter(
        (flag) => !flag.includes("dangerously"),
      );
      args.push(...safeExtra);
    }

    let accumulatedText = "";

    const rpc = new JsonRpcStdioClient({
      command: binary,
      args,
      cwd: brief.workspaceDir,
      onNotification: (method, params) => {
        if (method !== "session/update") return;
        const update = (params.update ?? params) as Record<string, unknown>;
        const updateType = String(update.sessionUpdate ?? update.type ?? "");

        if (updateType === "agent_message_chunk") {
          const content = update.content as { text?: string } | undefined;
          if (content?.text) {
            accumulatedText += content.text;
          }
        } else if (updateType === "agent_thought_chunk") {
          const content = update.content as { text?: string } | undefined;
          if (content?.text?.trim()) {
            callbacks.onStep({
              type: "thought",
              summary: content.text.trim().slice(0, 160),
            });
          }
        } else if (updateType === "tool_call" || updateType === "tool_call_update") {
          const title = String(update.title ?? update.name ?? "工具调用");
          const status = String(update.status ?? "");
          callbacks.onStep({
            type: status === "completed" ? "tool_result" : "tool_call",
            summary: status ? `${title} (${status})` : title,
            payload: update,
          });
        }
      },
      onServerRequest: async (method, params) => {
        if (method === "session/request_permission") {
          const toolCall = (params.toolCall ?? {}) as Record<string, unknown>;
          const options = (params.options ?? []) as Array<{
            optionId: string;
            kind?: string;
            name?: string;
          }>;
          const title = String(toolCall.title ?? "Antigravity CLI 权限审批");
          const rawInput = toolCall.rawInput
            ? JSON.stringify(toolCall.rawInput).slice(0, 300)
            : "";

          callbacks.onStep({
            type: "progress",
            summary: `等待用户审批（agy acp）：${title}`,
          });

          const decision = await callbacks.requestApproval({
            title,
            summary: rawInput ? `${title}\n${rawInput}` : title,
            command:
              typeof (toolCall.rawInput as Record<string, unknown> | undefined)
                ?.command === "string"
                ? String((toolCall.rawInput as Record<string, unknown>).command)
                : undefined,
            warning: "由 agy acp 发起的敏感操作授权请求，请确认后放行。",
          });

          const allowOpt = options.find((o) => o.kind?.startsWith("allow"));
          const rejectOpt = options.find((o) => o.kind?.startsWith("reject"));
          if (decision.approved && allowOpt) {
            return {
              outcome: { outcome: "selected", optionId: allowOpt.optionId },
            };
          }
          if (!decision.approved && rejectOpt) {
            return {
              outcome: { outcome: "selected", optionId: rejectOpt.optionId },
            };
          }
          return { outcome: { outcome: "cancelled" } };
        }
        return {};
      },
    });

    const onAbort = () => {
      const active = this.activeSessions.get(brief.taskId);
      if (active) {
        rpc.notify("session/cancel", { sessionId: active.sessionId });
      }
      rpc.close();
    };
    callbacks.signal.addEventListener("abort", onAbort, { once: true });

    try {
      callbacks.onStep({
        type: "progress",
        summary: `正在启动 agy acp 沙箱会话（${brief.workspaceDir}）`,
      });

      await rpc.request("initialize", {
        protocolVersion: 1,
        clientInfo: { name: "lila-core", version: "0.2.0" },
        clientCapabilities: {},
      });

      let sessionId: string;
      if (brief.resumeSessionId) {
        try {
          await rpc.request("session/load", {
            sessionId: brief.resumeSessionId,
            cwd: brief.workspaceDir,
            mcpServers: [],
          });
          sessionId = brief.resumeSessionId;
        } catch {
          const created = await rpc.request<{ sessionId: string }>(
            "session/new",
            { cwd: brief.workspaceDir, mcpServers: [] },
          );
          sessionId = created.sessionId;
        }
      } else {
        const created = await rpc.request<{ sessionId: string }>(
          "session/new",
          { cwd: brief.workspaceDir, mcpServers: [] },
        );
        sessionId = created.sessionId;
      }

      const activeState: ActiveAcpSession = {
        rpc,
        sessionId,
        queuedSteers: [],
      };
      this.activeSessions.set(brief.taskId, activeState);

      const promptText = [
        `任务目标：${brief.objective}`,
        brief.contextSummary ? `空间背景：\n${brief.contextSummary}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      await rpc.request("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text: promptText }],
      }, 600000);

      // Process any steer instructions queued while the first prompt was running
      while (activeState.queuedSteers.length > 0 && !callbacks.signal.aborted) {
        const followUp = activeState.queuedSteers.splice(0).join("\n");
        callbacks.onStep({
          type: "progress",
          summary: `执行补充要求：${followUp}`,
        });
        await rpc.request("session/prompt", {
          sessionId,
          prompt: [{ type: "text", text: `用户补充要求：\n${followUp}` }],
        }, 600000);
      }

      const diff = await collectGitDiffSummary(brief.workspaceDir);
      return {
        summary: accumulatedText.trim() || "agy acp 工程师已完成任务执行。",
        changedFiles: diff.changedFiles,
        diffText: diff.diffText,
        externalSessionId: sessionId,
      };
    } finally {
      callbacks.signal.removeEventListener("abort", onAbort);
      this.activeSessions.delete(brief.taskId);
      rpc.close();
    }
  }
}
