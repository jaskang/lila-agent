import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  Bot,
  PendingItem,
  ServerEvent,
  SpaceArtifact,
  Task,
  TaskStep,
} from "@lila/protocol";

import { checkGhCliAvailable } from "../coding/command-guard.js";
import type {
  CodingApprovalDecision,
  CodingApprovalRequest,
  CodingExecutionResult,
  ExecutorHttpMcpServer,
} from "../coding/executor.js";
import type { CodingExecutorRegistry } from "../coding/registry.js";
import type { SpaceReadOnlyMcpServer } from "../coding/space-readonly-mcp.js";
import { generateModelText, type ModelGateway } from "../model/gateway.js";
import type { SpaceRepository } from "../storage/spaces.js";
import type { StoredTaskBrief, TaskRepository } from "../storage/tasks.js";

function sanitizePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "default";
}

interface ActiveTaskHandle {
  taskId: string;
  bot: Bot;
  abortController: AbortController;
  promise: Promise<void>;
}

export interface SpaceOrchestratorOptions {
  spaces: SpaceRepository;
  tasks: TaskRepository;
  gateway: ModelGateway;
  executors: CodingExecutorRegistry;
  artifactsDir: string;
  workspacesDir?: string;
  spaceMcpServer?: SpaceReadOnlyMcpServer;
  emitEvent: (event: ServerEvent) => void;
  builtinWorkerRunner?: (params: {
    bot: Bot;
    brief: StoredTaskBrief;
    signal: AbortSignal;
  }) => Promise<string>;
}

export class SpaceOrchestrator {
  private readonly spaces: SpaceRepository;
  private readonly tasks: TaskRepository;
  private readonly gateway: ModelGateway;
  private readonly executors: CodingExecutorRegistry;
  private readonly artifactsDir: string;
  private readonly workspacesDir: string;
  private readonly spaceMcpServer?: SpaceReadOnlyMcpServer;
  private readonly emitEvent: (event: ServerEvent) => void;
  private readonly builtinWorkerRunner?: SpaceOrchestratorOptions["builtinWorkerRunner"];

  private readonly activeTasks = new Map<string, ActiveTaskHandle>();
  private readonly pendingResolvers = new Map<
    string,
    (decision: CodingApprovalDecision) => void
  >();

  constructor(options: SpaceOrchestratorOptions) {
    this.spaces = options.spaces;
    this.tasks = options.tasks;
    this.gateway = options.gateway;
    this.executors = options.executors;
    this.artifactsDir = options.artifactsDir;
    this.workspacesDir =
      options.workspacesDir ?? join(dirname(options.artifactsDir), "bot-workspaces");
    this.spaceMcpServer = options.spaceMcpServer;
    this.emitEvent = options.emitEvent;
    this.builtinWorkerRunner = options.builtinWorkerRunner;
    mkdirSync(this.artifactsDir, { recursive: true });
    mkdirSync(this.workspacesDir, { recursive: true });
  }

  recoverInterruptedOnBoot(): Task[] {
    return this.tasks.markIncompleteTasksInterrupted();
  }

  dispatchTask(input: {
    spaceId: string;
    topicId?: string | null;
    botId: string;
    title: string;
    objective: string;
    contextSummary?: string;
    workspaceDir?: string;
  }): Task {
    const bot = this.spaces.getBot(input.botId);
    if (!bot || bot.spaceId !== input.spaceId) {
      throw new Error(`未找到空间成员：${input.botId}`);
    }
    if (bot.isLead) {
      throw new Error("不能向总管 Bot 派发后台任务，请选择专业成员。");
    }

    const enabledDirs = this.spaces.listEnabledWorkspaceDirs(
      input.spaceId,
      input.topicId ?? null,
    );
    let workspaceDir = input.workspaceDir?.trim() || enabledDirs[0];
    let additionalDirs = enabledDirs.filter((d) => d !== workspaceDir);
    let isScratchWorkspace = false;

    if (bot.executorKind !== "builtin") {
      if (!workspaceDir) {
        if (bot.executorKind === "agy_acp") {
          workspaceDir = join(
            this.workspacesDir,
            sanitizePathSegment(input.spaceId),
            sanitizePathSegment(bot.id),
          );
          mkdirSync(workspaceDir, { recursive: true });
          additionalDirs = [];
          isScratchWorkspace = true;
        } else {
          throw new Error(
            `成员「${bot.name}」需要本地工作区目录，请先在左侧「数据源」绑定至少一个本地代码目录。`,
          );
        }
      } else if (enabledDirs.length > 0 && !enabledDirs.includes(workspaceDir)) {
        throw new Error(`目录 ${workspaceDir} 不在当前空间已启用的本地工作区范围内。`);
      } else if (enabledDirs.length === 0) {
        throw new Error(`目录 ${workspaceDir} 不在当前空间已启用的本地工作区范围内。`);
      }
    } else {
      additionalDirs = [];
    }

    const brief: StoredTaskBrief = {
      objective: input.objective.trim(),
      contextSummary: input.contextSummary?.trim() ?? "",
      workspaceDir,
      additionalDirs,
      ...(isScratchWorkspace ? { isScratchWorkspace: true } : {}),
    };

    const task = this.tasks.createTask({
      spaceId: input.spaceId,
      topicId: input.topicId ?? null,
      botId: bot.id,
      title: input.title,
      brief,
    });

    this.emitEvent({
      kind: "event",
      type: "task.updated",
      spaceId: input.spaceId,
      task,
    });

    this.startTaskExecution(task, bot, brief);
    return task;
  }

  async steerTask(taskId: string, instruction: string): Promise<TaskStep> {
    const task = this.tasks.getTask(taskId);
    if (!task) {
      throw new Error(`任务不存在：${taskId}`);
    }
    const trimmed = instruction.trim();
    if (!trimmed) {
      throw new Error("补充要求不能为空");
    }

    const step = this.tasks.appendStep(taskId, "steer", {
      summary: `用户补充要求：${trimmed}`,
      instruction: trimmed,
    });
    this.emitEvent({
      kind: "event",
      type: "task.step_appended",
      spaceId: task.spaceId,
      taskId,
      step,
    });

    const active = this.activeTasks.get(taskId);
    if (active && active.bot.executorKind !== "builtin") {
      const executor = this.executors.get(active.bot.executorKind);
      if (executor.steer) {
        await executor.steer(taskId, trimmed);
      }
    }

    return step;
  }

  cancelTask(taskId: string): Task {
    const task = this.tasks.getTask(taskId);
    if (!task) {
      throw new Error(`任务不存在：${taskId}`);
    }

    const active = this.activeTasks.get(taskId);
    if (active) {
      active.abortController.abort();
    }

    // Reject any pending approval waiting for this task
    for (const item of this.tasks.listPendingByTask(taskId)) {
      if (item.status === "pending") {
        const { resolved, item: updatedItem } = this.tasks.resolvePendingAtomic(
          item.id,
          "rejected",
          { reason: "任务已取消" },
        );
        if (resolved && updatedItem) {
          this.emitEvent({
            kind: "event",
            type: "pending.updated",
            spaceId: task.spaceId,
            item: updatedItem,
          });
        }
        const wake = this.pendingResolvers.get(item.id);
        if (wake) {
          this.pendingResolvers.delete(item.id);
          wake({ approved: false, note: "任务已取消" });
        }
      }
    }

    const updated = this.tasks.updateTask(taskId, {
      status: "cancelled",
      progressText: "已取消",
      finishedAt: new Date().toISOString(),
    })!;
    this.emitEvent({
      kind: "event",
      type: "task.updated",
      spaceId: task.spaceId,
      task: updated,
    });

    this.spaces.setBotStatus(task.botId, "idle");
    this.emitEvent({
      kind: "event",
      type: "bot.status_changed",
      spaceId: task.spaceId,
      botId: task.botId,
      status: "idle",
    });

    return updated;
  }

  resumeTask(taskId: string): Task {
    const task = this.tasks.getTask(taskId);
    if (!task) {
      throw new Error(`任务不存在：${taskId}`);
    }
    if (this.activeTasks.has(taskId)) {
      return task;
    }
    const bot = this.spaces.getBot(task.botId);
    if (!bot) {
      throw new Error(`任务关联的成员已不存在：${task.botId}`);
    }
    const brief = this.tasks.getTaskBrief(taskId);
    if (!brief) {
      throw new Error("任务缺少原始简报，无法恢复执行");
    }

    const resumed = this.tasks.updateTask(taskId, {
      status: "queued",
      progressText: "正在恢复执行…",
      errorText: null,
      finishedAt: null,
    })!;
    this.emitEvent({
      kind: "event",
      type: "task.updated",
      spaceId: task.spaceId,
      task: resumed,
    });

    this.startTaskExecution(resumed, bot, brief, task.externalSessionId ?? undefined);
    return resumed;
  }

  inspectTask(taskId: string): {
    task: Task;
    steps: TaskStep[];
    artifacts: SpaceArtifact[];
    pendingItems: PendingItem[];
  } | null {
    const task = this.tasks.getTask(taskId);
    if (!task) return null;
    return {
      task,
      steps: this.tasks.listSteps(taskId),
      artifacts: this.spaces.listArtifactsByTask(taskId),
      pendingItems: this.tasks.listPendingByTask(taskId),
    };
  }

  resolvePending(
    pendingId: string,
    decision: "approved" | "edited_approved" | "rejected" | "answered",
    response?: Record<string, unknown>,
  ): PendingItem {
    const { resolved, item } = this.tasks.resolvePendingAtomic(
      pendingId,
      decision,
      response,
    );
    if (!item) {
      throw new Error(`待拍板项不存在：${pendingId}`);
    }
    if (!resolved) {
      throw new Error("该待拍板项已处理，不会重复执行。");
    }

    this.emitEvent({
      kind: "event",
      type: "pending.updated",
      spaceId: item.spaceId,
      item,
    });

    const approved = decision === "approved" || decision === "edited_approved" || decision === "answered";
    const note =
      typeof response?.note === "string"
        ? response.note
        : typeof response?.answer === "string"
          ? response.answer
          : undefined;

    if (item.taskId) {
      const task = this.tasks.getTask(item.taskId);
      if (task && task.status === "waiting_user") {
        const running = this.tasks.updateTask(task.id, {
          status: "running",
          progressText: approved ? "已获用户批准，继续执行…" : "用户已驳回操作，调整方案中…",
        });
        if (running) {
          this.emitEvent({
            kind: "event",
            type: "task.updated",
            spaceId: task.spaceId,
            task: running,
          });
        }
      }
    }

    const wake = this.pendingResolvers.get(pendingId);
    if (wake) {
      this.pendingResolvers.delete(pendingId);
      wake({ approved, note });
    }

    return item;
  }

  async waitForAllTasks(): Promise<void> {
    await Promise.all(
      Array.from(this.activeTasks.values()).map((h) => h.promise.catch(() => undefined)),
    );
  }

  private startTaskExecution(
    task: Task,
    bot: Bot,
    brief: StoredTaskBrief,
    resumeSessionId?: string,
  ): void {
    const abortController = new AbortController();
    const promise = this.executeTaskLoop(
      task,
      bot,
      brief,
      abortController.signal,
      resumeSessionId,
    ).finally(() => {
      this.activeTasks.delete(task.id);
    });

    this.activeTasks.set(task.id, {
      taskId: task.id,
      bot,
      abortController,
      promise,
    });
  }

  private async executeTaskLoop(
    initialTask: Task,
    bot: Bot,
    brief: StoredTaskBrief,
    signal: AbortSignal,
    resumeSessionId?: string,
  ): Promise<void> {
    this.spaces.setBotStatus(bot.id, "busy");
    this.emitEvent({
      kind: "event",
      type: "bot.status_changed",
      spaceId: initialTask.spaceId,
      botId: bot.id,
      status: "busy",
    });

    const runningTask = this.tasks.updateTask(initialTask.id, {
      status: "running",
      progressText: `${bot.name} 正在后台处理…`,
    })!;
    this.emitEvent({
      kind: "event",
      type: "task.updated",
      spaceId: initialTask.spaceId,
      task: runningTask,
    });

    const recordStep = (
      stepType: "thought" | "tool_call" | "tool_result" | "artifact",
      summary: string,
      payload?: Record<string, unknown>,
    ) => {
      const step = this.tasks.appendStep(initialTask.id, stepType, {
        summary,
        ...payload,
      });
      this.emitEvent({
        kind: "event",
        type: "task.step_appended",
        spaceId: initialTask.spaceId,
        taskId: initialTask.id,
        step,
      });
      const updated = this.tasks.updateTask(initialTask.id, {
        progressText: summary.slice(0, 120),
      });
      if (updated) {
        this.emitEvent({
          kind: "event",
          type: "task.updated",
          spaceId: initialTask.spaceId,
          task: updated,
        });
      }
    };

    const requestApproval = async (
      req: CodingApprovalRequest,
    ): Promise<CodingApprovalDecision> => {
      if (signal.aborted) {
        return { approved: false, note: "任务已取消" };
      }

      const pendingItem = this.tasks.createPendingItem({
        spaceId: initialTask.spaceId,
        topicId: initialTask.topicId,
        taskId: initialTask.id,
        botId: bot.id,
        kind: "action_approval",
        title: req.title,
        preview: {
          summary: req.summary,
          command: req.command ?? null,
          warning: req.warning ?? "请确认是否允许执行该高风险操作。",
          botName: bot.name,
          executorKind: bot.executorKind,
          workspaceDir: brief.workspaceDir ?? null,
        },
        actionPayload: {
          command: req.command ?? null,
        },
      });

      this.emitEvent({
        kind: "event",
        type: "pending.updated",
        spaceId: initialTask.spaceId,
        item: pendingItem,
      });

      const waitingTask = this.tasks.updateTask(initialTask.id, {
        status: "waiting_user",
        progressText: `待确认：${req.title}`,
      });
      if (waitingTask) {
        this.emitEvent({
          kind: "event",
          type: "task.updated",
          spaceId: initialTask.spaceId,
          task: waitingTask,
        });
      }

      const noticeMsg = this.spaces.appendMessage({
        spaceId: initialTask.spaceId,
        topicId: initialTask.topicId,
        senderType: "worker",
        senderBotId: bot.id,
        kind: "pending_notice",
        content: req.summary,
        meta: {
          pendingId: pendingItem.id,
          taskId: initialTask.id,
          botName: bot.name,
        },
      });
      this.emitEvent({
        kind: "event",
        type: "message.created",
        spaceId: initialTask.spaceId,
        message: noticeMsg,
      });

      return new Promise<CodingApprovalDecision>((resolve) => {
        this.pendingResolvers.set(pendingItem.id, resolve);
      });
    };

    try {
      let result: CodingExecutionResult;

      if (bot.executorKind === "builtin") {
        recordStep("thought", `${bot.name} 开始分析任务：${initialTask.title}`);
        const text = this.builtinWorkerRunner
          ? await this.builtinWorkerRunner({ bot, brief, signal })
          : await this.runBuiltinWorker(bot, brief, signal);
        result = {
          summary: text,
          changedFiles: [],
        };
      } else {
        const executor = this.executors.get(bot.executorKind);
        const allowGhCli = await checkGhCliAvailable();
        const workspaceDir =
          brief.workspaceDir ??
          join(
            this.workspacesDir,
            sanitizePathSegment(initialTask.spaceId),
            sanitizePathSegment(bot.id),
          );
        if (brief.isScratchWorkspace || !brief.workspaceDir) {
          mkdirSync(workspaceDir, { recursive: true });
        }

        let mcpServers: ExecutorHttpMcpServer[] | undefined;
        let revokeMcp: (() => void) | undefined;
        if (this.spaceMcpServer && bot.executorKind === "agy_acp") {
          try {
            const access = await this.spaceMcpServer.issueTaskAccess({
              spaceId: initialTask.spaceId,
              botId: bot.id,
              taskId: initialTask.id,
            });
            mcpServers = [access.mcpServer];
            revokeMcp = access.revoke;
          } catch {
            // Do not block task execution if local read-only MCP fails to bind
          }
        }

        try {
          result = await executor.runTask(
            {
              taskId: initialTask.id,
              spaceId: initialTask.spaceId,
              topicId: initialTask.topicId,
              workspaceDir,
              additionalDirs: brief.additionalDirs,
              isScratchWorkspace: brief.isScratchWorkspace || !brief.workspaceDir,
              botName: bot.name,
              botRoleKey: bot.roleKey,
              systemPrompt: bot.systemPrompt,
              objective: brief.objective,
              contextSummary: brief.contextSummary,
              allowGhCli,
              resumeSessionId,
              executorConfig: bot.executorConfig ?? undefined,
              mcpServers,
            },
            {
              onStep: (ev) => {
                const mappedType =
                  ev.type === "progress" ? "thought" : ev.type;
                recordStep(mappedType, ev.summary, ev.payload);
              },
              requestApproval,
              signal,
            },
          );
        } finally {
          revokeMcp?.();
        }
      }

      if (signal.aborted) return;

      // Persist Git Diff artifact if code changed
      let diffArtifact: SpaceArtifact | null = null;
      if (result.diffText && result.diffText.trim().length > 0) {
        const diffPath = join(this.artifactsDir, `${initialTask.id}.diff`);
        writeFileSync(diffPath, result.diffText, "utf8");
        let addCount = 0;
        let delCount = 0;
        for (const line of result.diffText.split("\n")) {
          if (line.startsWith("+") && !line.startsWith("+++")) addCount += 1;
          if (line.startsWith("-") && !line.startsWith("---")) delCount += 1;
        }
        diffArtifact = this.spaces.createArtifact({
          spaceId: initialTask.spaceId,
          topicId: initialTask.topicId,
          taskId: initialTask.id,
          kind: "git_diff",
          title:
            result.changedFiles[0]
              ? `${result.changedFiles[0]}${result.changedFiles.length > 1 ? ` 等 ${result.changedFiles.length} 个文件` : ""}`
              : `${initialTask.title} · Diff`,
          filePath: diffPath,
          meta: {
            changedFiles: result.changedFiles,
            diffAdd: addCount,
            diffDel: delCount,
            diffText: result.diffText.slice(0, 16000),
          },
        });
        this.emitEvent({
          kind: "event",
          type: "artifact.created",
          spaceId: initialTask.spaceId,
          artifact: diffArtifact,
        });
        recordStep("artifact", `已生成代码变更记录（+${addCount} / -${delCount}）`, {
          artifactId: diffArtifact.id,
          changedFiles: result.changedFiles,
        });
      }

      const completedTask = this.tasks.updateTask(initialTask.id, {
        status: "completed",
        progressText: "已完成",
        resultSummary: result.summary,
        externalSessionId: result.externalSessionId ?? null,
        finishedAt: new Date().toISOString(),
      })!;
      this.emitEvent({
        kind: "event",
        type: "task.updated",
        spaceId: initialTask.spaceId,
        task: completedTask,
      });

      const leadBot = this.spaces.ensureLeadBot(initialTask.spaceId);
      const changedNote =
        result.changedFiles.length > 0
          ? `\n\n变更文件：${result.changedFiles.join("、")}`
          : "";
      const reportMsg = this.spaces.appendMessage({
        spaceId: initialTask.spaceId,
        topicId: initialTask.topicId,
        senderType: "lead",
        senderBotId: leadBot.id,
        kind: "task_report",
        content: `「${bot.name}」已完成任务「${initialTask.title}」：\n\n${result.summary}${changedNote}`,
        meta: {
          taskId: initialTask.id,
          botId: bot.id,
          botName: bot.name,
          executorKind: bot.executorKind,
          artifactId: diffArtifact?.id ?? null,
        },
      });
      this.emitEvent({
        kind: "event",
        type: "message.created",
        spaceId: initialTask.spaceId,
        message: reportMsg,
      });
    } catch (err) {
      if (signal.aborted) return;
      const errorText = err instanceof Error ? err.message : String(err);
      const failedTask = this.tasks.updateTask(initialTask.id, {
        status: "failed",
        progressText: "执行失败",
        errorText,
        finishedAt: new Date().toISOString(),
      })!;
      this.emitEvent({
        kind: "event",
        type: "task.updated",
        spaceId: initialTask.spaceId,
        task: failedTask,
      });

      const leadBot = this.spaces.ensureLeadBot(initialTask.spaceId);
      const failMsg = this.spaces.appendMessage({
        spaceId: initialTask.spaceId,
        topicId: initialTask.topicId,
        senderType: "lead",
        senderBotId: leadBot.id,
        kind: "task_report",
        content: `「${bot.name}」执行任务「${initialTask.title}」时遇到问题：${errorText}`,
        meta: {
          taskId: initialTask.id,
          botId: bot.id,
          botName: bot.name,
          failed: true,
        },
      });
      this.emitEvent({
        kind: "event",
        type: "message.created",
        spaceId: initialTask.spaceId,
        message: failMsg,
      });
    } finally {
      this.spaces.setBotStatus(bot.id, "idle");
      this.emitEvent({
        kind: "event",
        type: "bot.status_changed",
        spaceId: initialTask.spaceId,
        botId: bot.id,
        status: "idle",
      });
    }
  }

  private async runBuiltinWorker(
    bot: Bot,
    brief: StoredTaskBrief,
    signal: AbortSignal,
  ): Promise<string> {
    const resolved = await this.gateway.resolveModel(
      bot.modelProfile,
      bot.executorConfig?.modelOverride,
    );
    const result = await generateModelText(resolved.provider.kind, {
      model: resolved.model,
      system: bot.systemPrompt,
      prompt: [
        `任务目标：${brief.objective}`,
        brief.contextSummary ? `空间背景：\n${brief.contextSummary}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      abortSignal: signal,
    });
    return result.text.trim() || `${bot.name} 已完成分析任务。`;
  }
}
