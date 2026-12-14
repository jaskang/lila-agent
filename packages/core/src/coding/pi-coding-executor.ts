import { resolve as resolvePath } from "node:path";
import {
  createBashTool,
  createEditTool,
  createFindTool,
  createGrepTool,
  createReadTool,
  createWriteTool,
  type BashOperations,
} from "@earendil-works/pi-coding-agent";
import type { BotExecutorConfig } from "@lila/protocol";
import { stepCountIs, streamText, tool } from "ai";
import { z } from "zod";
import type { ModelGateway } from "../model/gateway.js";
import {
  checkGhCliAvailable,
  classifyShellCommand,
  collectGitDiffSummary,
  executeWorkspaceCommand,
  isPathInsideRoots,
} from "./command-guard.js";
import type {
  CodingApprovalDecision,
  CodingApprovalRequest,
  CodingExecutionResult,
  CodingExecutor,
  CodingExecutorAvailability,
  CodingStepEvent,
  CodingTaskBrief,
} from "./executor.js";

function extractToolText(result: { content?: Array<{ type: string; text?: string }> }): string {
  if (!result.content) return "";
  return result.content
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text!)
    .join("\n");
}

export class PiCodingExecutor implements CodingExecutor {
  readonly kind = "pi_coding" as const;
  private readonly gateway: ModelGateway;
  private readonly steerQueues = new Map<string, string[]>();

  constructor(gateway: ModelGateway) {
    this.gateway = gateway;
  }

  async checkAvailability(_config?: BotExecutorConfig): Promise<CodingExecutorAvailability> {
    const ghAvailable = await checkGhCliAvailable();
    return {
      available: true,
      version: ghAvailable ? "pi-coding-agent (built-in · gh CLI ready)" : "pi-coding-agent (built-in)",
    };
  }

  async steer(taskId: string, instruction: string): Promise<void> {
    const list = this.steerQueues.get(taskId) ?? [];
    list.push(instruction);
    this.steerQueues.set(taskId, list);
  }

  async runTask(
    brief: CodingTaskBrief,
    callbacks: {
      onStep: (event: CodingStepEvent) => void;
      requestApproval: (req: CodingApprovalRequest) => Promise<CodingApprovalDecision>;
      signal: AbortSignal;
    },
  ): Promise<CodingExecutionResult> {
    const allowedRoots = [brief.workspaceDir, ...(brief.additionalDirs ?? [])];
    const resolved = await this.gateway.resolveModel(
      "worker_coding",
      brief.executorConfig?.modelOverride,
    );

    const piRead = createReadTool(brief.workspaceDir);
    const piEdit = createEditTool(brief.workspaceDir);
    const piWrite = createWriteTool(brief.workspaceDir);
    const piGrep = createGrepTool(brief.workspaceDir);
    const piFind = createFindTool(brief.workspaceDir);

    const assertInsideWorkspace = (targetPath: string): string => {
      const abs = resolvePath(brief.workspaceDir, targetPath);
      if (!isPathInsideRoots(abs, allowedRoots)) {
        throw new Error(`路径越界：${targetPath} 不在空间绑定的本地工作区目录内`);
      }
      return abs;
    };

    const guardedBashOps: BashOperations = {
      exec: async (command, cwd, { onData, signal, timeout }) => {
        const classification = classifyShellCommand(command);
        let useSandbox = true;

        if (classification.action === "require_approval") {
          callbacks.onStep({
            type: "progress",
            summary: `等待用户审批高风险命令：${command}`,
            payload: { command, reason: classification.reason },
          });
          const decision = await callbacks.requestApproval({
            title: classification.reason ?? "确认执行终端命令",
            summary: `工程师请求执行命令：${command}`,
            command,
            warning: classification.warning,
          });
          if (!decision.approved) {
            throw new Error(
              `用户拒绝执行命令「${command}」${decision.note ? `：${decision.note}` : ""}`,
            );
          }
          // Approved git push / gh commands need network access outside restrictive sandbox
          useSandbox = false;
        }

        const res = await executeWorkspaceCommand({
          command,
          cwd,
          additionalDirs: brief.additionalDirs,
          timeoutMs: timeout ? timeout * 1000 : 60000,
          signal: signal ?? callbacks.signal,
          useSandbox,
          onChunk: onData,
        });
        return { exitCode: res.exitCode };
      },
    };

    const piBash = createBashTool(brief.workspaceDir, {
      operations: guardedBashOps,
    });

    const drainSteer = (): string | null => {
      const queued = this.steerQueues.get(brief.taskId);
      if (!queued || queued.length === 0) return null;
      const merged = queued.splice(0).join("\n");
      return `[用户补充要求] ${merged}`;
    };

    const tools = {
      read: tool({
        description: "读取绑定工作区内的文件内容（支持 offset/limit 分段读取）",
        inputSchema: z.object({
          path: z.string(),
          offset: z.number().int().min(1).optional(),
          limit: z.number().int().min(1).optional(),
        }),
        execute: async (input) => {
          assertInsideWorkspace(input.path);
          callbacks.onStep({
            type: "tool_call",
            summary: `读取文件 ${input.path}`,
            payload: { tool: "read", path: input.path },
          });
          const out = await piRead.execute(`read-${Date.now()}`, input, callbacks.signal);
          const text = extractToolText(out);
          const steerNote = drainSteer();
          return steerNote ? `${text}\n\n${steerNote}` : text;
        },
      }),
      edit: tool({
        description: "精确替换绑定工作区内文件中的指定文本片段",
        inputSchema: z.object({
          path: z.string(),
          oldText: z.string(),
          newText: z.string(),
        }),
        execute: async (input) => {
          assertInsideWorkspace(input.path);
          callbacks.onStep({
            type: "tool_call",
            summary: `编辑文件 ${input.path}`,
            payload: { tool: "edit", path: input.path },
          });
          const out = await piEdit.execute(
            `edit-${Date.now()}`,
            {
              path: input.path,
              edits: [{ oldText: input.oldText, newText: input.newText }],
            },
            callbacks.signal,
          );
          const text = extractToolText(out);
          callbacks.onStep({
            type: "tool_result",
            summary: `已更新 ${input.path}`,
            payload: { tool: "edit", path: input.path },
          });
          const steerNote = drainSteer();
          return steerNote ? `${text}\n\n${steerNote}` : text;
        },
      }),
      write: tool({
        description: "在绑定工作区内写入或新建文件",
        inputSchema: z.object({
          path: z.string(),
          content: z.string(),
        }),
        execute: async (input) => {
          assertInsideWorkspace(input.path);
          callbacks.onStep({
            type: "tool_call",
            summary: `写入文件 ${input.path}`,
            payload: { tool: "write", path: input.path },
          });
          const out = await piWrite.execute(`write-${Date.now()}`, input, callbacks.signal);
          const text = extractToolText(out);
          callbacks.onStep({
            type: "tool_result",
            summary: `已写入 ${input.path}`,
            payload: { tool: "write", path: input.path },
          });
          const steerNote = drainSteer();
          return steerNote ? `${text}\n\n${steerNote}` : text;
        },
      }),
      grep: tool({
        description: "在工作区内搜索代码内容",
        inputSchema: z.object({
          pattern: z.string(),
          path: z.string().optional(),
          glob: z.string().optional(),
        }),
        execute: async (input) => {
          if (input.path) assertInsideWorkspace(input.path);
          callbacks.onStep({
            type: "tool_call",
            summary: `搜索代码：${input.pattern}`,
            payload: { tool: "grep", pattern: input.pattern },
          });
          const out = await piGrep.execute(`grep-${Date.now()}`, input, callbacks.signal);
          return extractToolText(out);
        },
      }),
      find: tool({
        description: "按通配符查找工作区内的文件",
        inputSchema: z.object({
          pattern: z.string(),
          path: z.string().optional(),
        }),
        execute: async (input) => {
          if (input.path) assertInsideWorkspace(input.path);
          callbacks.onStep({
            type: "tool_call",
            summary: `查找文件：${input.pattern}`,
            payload: { tool: "find", pattern: input.pattern },
          });
          const out = await piFind.execute(`find-${Date.now()}`, input, callbacks.signal);
          return extractToolText(out);
        },
      }),
      bash: tool({
        description: "在受 OS 沙箱保护的工作区内运行终端命令（如测试、构建、git 状态或 gh CLI）",
        inputSchema: z.object({
          command: z.string(),
          timeout: z.number().int().min(1).max(180).optional(),
        }),
        execute: async (input) => {
          callbacks.onStep({
            type: "tool_call",
            summary: `运行命令：${input.command}`,
            payload: { tool: "bash", command: input.command },
          });
          const out = await piBash.execute(`bash-${Date.now()}`, input, callbacks.signal);
          const text = extractToolText(out);
          callbacks.onStep({
            type: "tool_result",
            summary: `命令完成：${input.command}`,
            payload: { tool: "bash", command: input.command, output: text.slice(0, 1200) },
          });
          const steerNote = drainSteer();
          return steerNote ? `${text}\n\n${steerNote}` : text;
        },
      }),
    };

    const system = [
      "你是 Lila 空间内的工程师 Bot（pi-coding-agent 沙箱执行引擎）。",
      `当前授权工作区目录：${brief.workspaceDir}`,
      brief.allowGhCli
        ? "本机已检测到 gh CLI，可优先用 gh pr/issue/run view|list|diff 查看只读信息；写操作会自动弹窗由用户审批。"
        : "若需操作 GitHub，请先完成本地代码与测试改动，再明确说明建议操作。",
      "请先定位根因再精准修改代码，并运行相关测试验证。最后给出简明的中文修改总结。",
    ].join("\n");

    const prompt = [
      `任务目标：${brief.objective}`,
      brief.contextSummary ? `空间背景摘要：\n${brief.contextSummary}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    callbacks.onStep({
      type: "progress",
      summary: `开始在 ${brief.workspaceDir} 中执行任务（pi_coding）`,
    });

    try {
      const result = streamText({
        model: resolved.model,
        system,
        prompt,
        tools,
        stopWhen: stepCountIs(40),
        abortSignal: callbacks.signal,
      });

      let finalSummary = "";
      for await (const chunk of result.textStream) {
        finalSummary += chunk;
      }

      const diff = await collectGitDiffSummary(brief.workspaceDir);
      return {
        summary: finalSummary.trim() || "工程师已完成任务执行。",
        changedFiles: diff.changedFiles,
        diffText: diff.diffText,
      };
    } finally {
      this.steerQueues.delete(brief.taskId);
    }
  }
}
