import { tmpdir } from "node:os";
import type { BotExecutorConfig, ExecutorOptionItem } from "@lila/protocol";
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

interface AcpConfigOptionValue {
  value?: string;
  name?: string;
  description?: string;
}

interface AcpConfigOption {
  id?: string;
  options?: AcpConfigOptionValue[];
}

interface AcpSessionNewResult {
  sessionId: string;
  models?: {
    availableModels?: Array<{ modelId?: string; name?: string }>;
  };
  modes?: {
    availableModes?: Array<{ id?: string; name?: string; description?: string }>;
  };
  configOptions?: AcpConfigOption[];
}

interface CachedProbe {
  checkedAt: number;
  result: CodingExecutorAvailability;
}

const PROBE_CACHE_TTL_MS = 30_000;
const PROBE_TIMEOUT_MS = 8_000;

function extractSessionOptions(res: AcpSessionNewResult): {
  availableModels?: ExecutorOptionItem[];
  availableModes?: ExecutorOptionItem[];
  availableThoughtLevels?: ExecutorOptionItem[];
} {
  const configs = Array.isArray(res.configOptions) ? res.configOptions : [];
  const findConfigOptions = (id: string): ExecutorOptionItem[] | undefined => {
    const found = configs.find((c) => c.id === id);
    if (!found?.options?.length) return undefined;
    const mapped = found.options
      .filter((o): o is { value: string; name?: string; description?: string } =>
        typeof o.value === "string" && o.value.length > 0,
      )
      .map((o) => ({
        id: o.value,
        name: o.name?.trim() || o.value,
        ...(o.description ? { description: o.description } : {}),
      }));
    return mapped.length > 0 ? mapped : undefined;
  };

  let availableModels = findConfigOptions("model");
  if (!availableModels && res.models?.availableModels?.length) {
    availableModels = res.models.availableModels
      .filter((m): m is { modelId: string; name?: string } =>
        typeof m.modelId === "string" && m.modelId.length > 0,
      )
      .map((m) => ({
        id: m.modelId,
        name: m.name?.trim() || m.modelId,
      }));
  }

  let availableModes = findConfigOptions("mode");
  if (!availableModes && res.modes?.availableModes?.length) {
    availableModes = res.modes.availableModes
      .filter((m): m is { id: string; name?: string; description?: string } =>
        typeof m.id === "string" && m.id.length > 0,
      )
      .map((m) => ({
        id: m.id,
        name: m.name?.trim() || m.id,
        ...(m.description ? { description: m.description } : {}),
      }));
  }

  const availableThoughtLevels = findConfigOptions("thought_level");
  return {
    availableModels,
    availableModes,
    availableThoughtLevels,
  };
}

function buildWorkerSystemPrompt(brief: CodingTaskBrief): string {
  const parts: string[] = [];

  if (brief.botName) {
    parts.push(`你在当前 Lila 空间中扮演专业成员「${brief.botName}」。`);
  }
  if (brief.systemPrompt?.trim()) {
    parts.push(brief.systemPrompt.trim());
  }
  parts.push(
    "你正在独立后台任务上下文中执行总管 Bot 派发的异步任务：请直接、准确地完成目标，并在最终回复中给出结构化、可直接向用户汇报的结论（默认使用中文，除非任务另有要求）。",
  );
  if (brief.isScratchWorkspace) {
    parts.push(
      "注意：当前工作目录是 Lila 为本任务自动分配的空白隔离沙箱目录，并非用户的本地代码仓库；除非任务明确要求生成本地文件，否则不要假设该目录下存在业务源码。",
    );
  }
  if (brief.mcpServers && brief.mcpServers.length > 0) {
    parts.push(
      "你已挂载只读 MCP 工具（lila-space），可按需主动调用工具检索当前空间的历史对话、长期记忆（L3）、主题/范围清单、已采集的外部动态（GitHub / Asana / Email / WhatsApp）以及已绑定连接器的实时只读详情。",
    );
  }

  return parts.join("\n\n");
}

function isAuthErrorMessage(message: string): boolean {
  return /auth|login|logged\s*in|unauthenticated|credential|sign\s*in|oauth|token/i.test(
    message,
  );
}

export class AgyAcpExecutor implements CodingExecutor {
  readonly kind = "agy_acp" as const;
  private readonly activeSessions = new Map<string, ActiveAcpSession>();
  private readonly probeCache = new Map<string, CachedProbe>();

  async checkAvailability(
    config?: BotExecutorConfig,
  ): Promise<CodingExecutorAvailability> {
    const bin = config?.binaryPath?.trim() || "agy";
    const cached = this.probeCache.get(bin);
    if (cached && Date.now() - cached.checkedAt < PROBE_CACHE_TTL_MS) {
      return cached.result;
    }

    const probe = await probeCliBinary(bin, ["--version"]);
    if (!probe.available) {
      const result: CodingExecutorAvailability = {
        available: false,
        authenticated: false,
        reason: "未检测到本机 agy CLI（请先安装 Antigravity CLI 并执行 agy acp --login）",
      };
      this.probeCache.set(bin, { checkedAt: Date.now(), result });
      return result;
    }

    if (process.env.LILA_SKIP_ACP_PROBE === "1") {
      const result: CodingExecutorAvailability = {
        available: true,
        authenticated: true,
        binaryPath: probe.binaryPath,
        version: probe.version,
      };
      this.probeCache.set(bin, { checkedAt: Date.now(), result });
      return result;
    }

    // Perform a lightweight ACP handshake + session/new probe to verify auth & fetch models
    const rpc = new JsonRpcStdioClient({
      command: probe.binaryPath || bin,
      args: ["acp", "--stdio", "--sandbox"],
      cwd: tmpdir(),
    });
    try {
      await rpc.request(
        "initialize",
        {
          protocolVersion: 1,
          clientInfo: { name: "lila-core-probe", version: "0.2.0" },
          clientCapabilities: {},
        },
        PROBE_TIMEOUT_MS,
      );
      const sessionRes = await rpc.request<AcpSessionNewResult>(
        "session/new",
        { cwd: tmpdir(), mcpServers: [] },
        PROBE_TIMEOUT_MS,
      );
      const options = extractSessionOptions(sessionRes);
      try {
        if (sessionRes.sessionId) {
          rpc.notify("session/close", { sessionId: sessionRes.sessionId });
        }
      } catch {
        // ignore close errors
      }
      const result: CodingExecutorAvailability = {
        available: true,
        authenticated: true,
        binaryPath: probe.binaryPath,
        version: probe.version,
        ...options,
      };
      this.probeCache.set(bin, { checkedAt: Date.now(), result });
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const result: CodingExecutorAvailability = {
        available: false,
        authenticated: !isAuthErrorMessage(message) ? undefined : false,
        binaryPath: probe.binaryPath,
        version: probe.version,
        reason: isAuthErrorMessage(message)
          ? "本机已安装 agy CLI，但尚未登录（请在终端运行 agy acp --login 完成认证）"
          : `agy acp 探测失败：${message.slice(0, 140)}`,
      };
      this.probeCache.set(bin, { checkedAt: Date.now(), result });
      return result;
    } finally {
      rpc.close();
    }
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
    let thoughtBuffer = "";
    let thoughtFlushTimer: ReturnType<typeof setTimeout> | null = null;
    const seenToolStates = new Map<string, string>();

    const flushThoughtBuffer = () => {
      if (thoughtFlushTimer) {
        clearTimeout(thoughtFlushTimer);
        thoughtFlushTimer = null;
      }
      const trimmed = thoughtBuffer.trim();
      thoughtBuffer = "";
      if (!trimmed) return;
      callbacks.onStep({
        type: "thought",
        summary: trimmed.replace(/\s+/g, " ").slice(0, 180),
      });
    };

    const scheduleThoughtFlush = () => {
      if (thoughtBuffer.length >= 160 || thoughtBuffer.includes("\n\n")) {
        flushThoughtBuffer();
        return;
      }
      if (!thoughtFlushTimer) {
        thoughtFlushTimer = setTimeout(flushThoughtBuffer, 1200);
      }
    };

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
          if (content?.text) {
            thoughtBuffer += content.text;
            scheduleThoughtFlush();
          }
        } else if (updateType === "tool_call" || updateType === "tool_call_update") {
          flushThoughtBuffer();
          const toolCallId = String(update.toolCallId ?? "");
          const title = String(update.title ?? update.name ?? "工具调用");
          const status = String(update.status ?? "");
          const isTerminal =
            status === "completed" || status === "failed" || status === "cancelled";

          if (toolCallId) {
            const prev = seenToolStates.get(toolCallId);
            if (prev === status && prev !== undefined) return;
            if (prev !== undefined && !isTerminal) return;
            seenToolStates.set(toolCallId, status || "started");
          } else if (updateType === "tool_call_update" && !isTerminal) {
            return;
          }

          callbacks.onStep({
            type: isTerminal ? "tool_result" : "tool_call",
            summary: status ? `${title} (${status})` : title,
            payload: {
              toolCallId: toolCallId || undefined,
              kind: update.kind,
              status: status || undefined,
            },
          });
        }
      },
      onServerRequest: async (method, params) => {
        if (method === "session/request_permission") {
          flushThoughtBuffer();
          const toolCall = (params.toolCall ?? {}) as Record<string, unknown>;
          const options = (params.options ?? []) as Array<{
            optionId: string;
            kind?: string;
            name?: string;
          }>;
          const title = String(toolCall.title ?? "Antigravity CLI 权限审批");
          const rawInputObj = toolCall.rawInput as
            | Record<string, unknown>
            | undefined;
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
              typeof rawInputObj?.command === "string"
                ? rawInputObj.command
                : typeof rawInputObj?.CommandLine === "string"
                  ? rawInputObj.CommandLine
                  : undefined,
            warning: "由 agy acp 发起的敏感操作授权请求，请确认后放行。",
          });

          const allowOpt =
            options.find((o) => o.kind === "allow_once") ??
            options.find((o) => o.kind?.startsWith("allow"));
          const rejectOpt =
            options.find((o) => o.kind === "reject_once") ??
            options.find((o) => o.kind?.startsWith("reject"));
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
        summary: brief.isScratchWorkspace
          ? "正在启动 agy acp 隔离沙箱会话…"
          : `正在启动 agy acp 沙箱会话（${brief.workspaceDir}）`,
      });

      await rpc.request("initialize", {
        protocolVersion: 1,
        clientInfo: { name: "lila-core", version: "0.2.0" },
        clientCapabilities: {},
      });

      const mcpServers = brief.mcpServers ?? [];
      const systemPromptAppend = buildWorkerSystemPrompt(brief);
      const sessionMeta = systemPromptAppend
        ? { antigravity: { systemPrompt: { append: systemPromptAppend } } }
        : undefined;

      let sessionId: string;
      if (brief.resumeSessionId) {
        try {
          await rpc.request("session/load", {
            sessionId: brief.resumeSessionId,
            cwd: brief.workspaceDir,
            mcpServers,
            ...(sessionMeta ? { _meta: sessionMeta } : {}),
          });
          sessionId = brief.resumeSessionId;
        } catch {
          const created = await rpc.request<AcpSessionNewResult>(
            "session/new",
            {
              cwd: brief.workspaceDir,
              mcpServers,
              ...(sessionMeta ? { _meta: sessionMeta } : {}),
            },
          );
          sessionId = created.sessionId;
        }
      } else {
        const created = await rpc.request<AcpSessionNewResult>("session/new", {
          cwd: brief.workspaceDir,
          mcpServers,
          ...(sessionMeta ? { _meta: sessionMeta } : {}),
        });
        sessionId = created.sessionId;
      }

      // Apply optional model / thought_level / mode configuration
      const targetModel = brief.executorConfig?.model?.trim();
      if (targetModel) {
        try {
          await rpc.request("session/set_config_option", {
            sessionId,
            configId: "model",
            value: targetModel,
          });
        } catch {
          callbacks.onStep({
            type: "progress",
            summary: `未能应用指定模型「${targetModel}」，将使用 agy 默认模型`,
          });
        }
      }

      const targetEffort = brief.executorConfig?.reasoningEffort?.trim();
      if (targetEffort) {
        try {
          await rpc.request("session/set_config_option", {
            sessionId,
            configId: "thought_level",
            value: targetEffort,
          });
        } catch {
          // gracefully ignore unsupported thought level
        }
      }

      const targetMode = brief.executorConfig?.mode ?? "auto";
      try {
        await rpc.request("session/set_mode", {
          sessionId,
          modeId: targetMode,
        });
      } catch {
        // gracefully fall back to default mode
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

      await rpc.request(
        "session/prompt",
        {
          sessionId,
          prompt: [{ type: "text", text: promptText }],
        },
        600_000,
      );
      flushThoughtBuffer();

      // Process any steer instructions queued while the first prompt was running
      while (activeState.queuedSteers.length > 0 && !callbacks.signal.aborted) {
        const followUp = activeState.queuedSteers.splice(0).join("\n");
        callbacks.onStep({
          type: "progress",
          summary: `执行补充要求：${followUp}`,
        });
        await rpc.request(
          "session/prompt",
          {
            sessionId,
            prompt: [{ type: "text", text: `用户补充要求：\n${followUp}` }],
          },
          600_000,
        );
        flushThoughtBuffer();
      }

      const diff = brief.isScratchWorkspace
        ? { changedFiles: [], diffText: undefined }
        : await collectGitDiffSummary(brief.workspaceDir);
      return {
        summary:
          accumulatedText.trim() ||
          `${brief.botName ?? "agy acp 专业成员"}已完成任务执行。`,
        changedFiles: diff.changedFiles,
        diffText: diff.diffText,
        externalSessionId: sessionId,
      };
    } finally {
      flushThoughtBuffer();
      callbacks.signal.removeEventListener("abort", onAbort);
      const active = this.activeSessions.get(brief.taskId);
      if (active) {
        try {
          rpc.notify("session/close", { sessionId: active.sessionId });
        } catch {
          // ignore
        }
      }
      this.activeSessions.delete(brief.taskId);
      rpc.close();
    }
  }
}
