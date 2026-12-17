import type { ConnectorRegistry } from "@lila/plugins";
import type {
  ModelProfileBinding,
  ModelProviderConfig,
  PendingItem,
  ServerEvent,
  SpaceMemory,
  SpaceMessage,
  Task,
} from "@lila/protocol";
import {
  stepCountIs,
  streamText,
  tool,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
} from "ai";
import { z } from "zod";
import type { ContextEngine } from "../context/context-engine.js";
import {
  describeModelError,
  type ModelGateway,
} from "../model/gateway.js";
import type { SpaceOrchestrator } from "../orchestrator/space-orchestrator.js";
import type { PluginHost } from "../plugins/plugin-host.js";
import {
  toPublicAttachment,
  type AttachmentRepository,
} from "../storage/attachments.js";
import type { PluginRepository } from "../storage/plugins.js";
import type { SpaceRepository } from "../storage/spaces.js";

export interface LeadStreamParams {
  model: LanguageModel;
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  temperature?: number;
  abortSignal?: AbortSignal;
  /** When set, forces Step 0 to invoke one of these tools before switching back to auto. */
  forceFirstStepTools?: string[];
}

export type LeadStreamRunner = (params: LeadStreamParams) => AsyncIterable<string>;

async function* defaultStreamRunner(params: LeadStreamParams): AsyncIterable<string> {
  const forcedTools =
    params.forceFirstStepTools && params.forceFirstStepTools.length > 0
      ? params.forceFirstStepTools
      : null;

  const result = streamText({
    model: params.model,
    system: params.system,
    messages: params.messages,
    tools: params.tools,
    stopWhen: stepCountIs(5),
    temperature: params.temperature,
    abortSignal: params.abortSignal,
    ...(forcedTools
      ? {
          prepareStep: ({ stepNumber }) => {
            if (stepNumber === 0) {
              return {
                toolChoice: "required" as const,
                activeTools: forcedTools,
              };
            }
            return {
              toolChoice: "auto" as const,
            };
          },
        }
      : {}),
  });

  for await (const part of result.fullStream) {
    if (part.type === "error") throw part.error;
    if (part.type === "text-delta" && part.text) yield part.text;
  }
}

export interface LeadToolCallRecord {
  tool: string;
  ok: boolean;
  pendingId?: string;
  error?: string;
}

export function looksLikeHallucinatedApprovalCard(text: string): boolean {
  const normalized = text.replace(/[「」『』“”"'`*_（）()【】[\]]/g, "");
  if (
    /(预览(?:卡片)?已生成|确认卡片已生成|请确认这[条版份]?预览|点(?:击)?(?:下方|上方)?卡片.{0,8}(?:确认|发送|执行|按钮)|卡片.{0,8}确认发送|点确认即发出|等待你拍板)/.test(
      normalized,
    )
  ) {
    return true;
  }
  const hasRecipientAndContent =
    /(收件人|接收方|发送给|目标)[:：]/.test(normalized) &&
    /(内容|正文|消息)[:：]/.test(normalized);
  if (
    hasRecipientAndContent &&
    /(请确认|确认后|确认即发出|即发出|点击.{0,6}确认|回复确认)/.test(normalized)
  ) {
    return true;
  }
  return false;
}

export function formatConnectorActionToolName(
  connectorId: string,
  actionName: string,
): string {
  return `${connectorId}_${actionName}`.replace(/[^a-zA-Z0-9_-]/g, "_");
}

export interface LeadChatServiceOptions {
  spaces: SpaceRepository;
  attachments?: AttachmentRepository;
  gateway: ModelGateway;
  contextEngine: ContextEngine;
  orchestrator?: SpaceOrchestrator;
  connectors?: ConnectorRegistry;
  plugins?: PluginRepository;
  pluginHost?: PluginHost;
  emitEvent: (event: ServerEvent) => void;
  streamRunner?: LeadStreamRunner;
}

export class LeadChatService {
  private readonly spaces: SpaceRepository;
  private readonly attachments?: AttachmentRepository;
  private readonly gateway: ModelGateway;
  private readonly contextEngine: ContextEngine;
  private readonly orchestrator?: SpaceOrchestrator;
  private readonly connectors?: ConnectorRegistry;
  private readonly plugins?: PluginRepository;
  private readonly pluginHost?: PluginHost;
  private readonly emitEvent: (event: ServerEvent) => void;
  private readonly streamRunner: LeadStreamRunner;
  private readonly spaceQueues = new Map<string, Promise<void>>();
  private readonly activeControllers = new Map<
    string,
    { messageId: string; controller: AbortController }
  >();

  constructor(options: LeadChatServiceOptions) {
    this.spaces = options.spaces;
    this.attachments = options.attachments;
    this.gateway = options.gateway;
    this.contextEngine = options.contextEngine;
    this.orchestrator = options.orchestrator;
    this.connectors = options.connectors;
    this.plugins = options.plugins;
    this.pluginHost = options.pluginHost;
    this.emitEvent = options.emitEvent;
    this.streamRunner = options.streamRunner ?? defaultStreamRunner;
  }

  sendUserMessage(input: {
    clientMessageId?: string;
    spaceId: string;
    topicId?: string | null;
    content: string;
    attachmentIds?: string[];
  }): { userMessage: SpaceMessage; assistantMessageId: string } {
    const space = this.spaces.get(input.spaceId);
    if (!space) {
      throw new Error(`Space not found: ${input.spaceId}`);
    }

    const resolvedAttachments =
      input.attachmentIds && input.attachmentIds.length > 0 && this.attachments
        ? this.attachments.getManyForSpace(input.attachmentIds, input.spaceId)
        : [];
    if (
      input.attachmentIds &&
      input.attachmentIds.length > 0 &&
      resolvedAttachments.length === 0
    ) {
      throw new Error("未找到有效的附件，请重新上传后再发送。");
    }
    if (input.content.trim().length === 0 && resolvedAttachments.length === 0) {
      throw new Error("消息内容和附件不能同时为空。");
    }

    const leadBot = this.spaces.ensureLeadBot(input.spaceId);
    const publicAttachments =
      resolvedAttachments.length > 0
        ? resolvedAttachments.map(toPublicAttachment)
        : undefined;

    const userMessage = this.spaces.appendMessage({
      clientMessageId: input.clientMessageId,
      spaceId: input.spaceId,
      topicId: input.topicId ?? null,
      senderType: "user",
      senderBotId: null,
      kind: "chat",
      content: input.content,
      ...(publicAttachments ? { attachments: publicAttachments } : {}),
    });

    if (resolvedAttachments.length > 0 && this.attachments) {
      this.attachments.bindToMessage(
        resolvedAttachments.map((a) => a.id),
        userMessage.id,
        input.spaceId,
      );
    }
    this.emitEvent({
      kind: "event",
      type: "message.created",
      spaceId: input.spaceId,
      message: userMessage,
    });

    const assistantMessage = this.spaces.appendMessage({
      spaceId: input.spaceId,
      topicId: input.topicId ?? null,
      senderType: "lead",
      senderBotId: leadBot.id,
      kind: "chat",
      content: "",
      meta: { streaming: true },
    });
    this.emitEvent({
      kind: "event",
      type: "message.created",
      spaceId: input.spaceId,
      message: assistantMessage,
    });

    this.enqueueSpaceTurn(input.spaceId, async () => {
      await this.runLeadTurn({
        spaceId: input.spaceId,
        leadBotId: leadBot.id,
        modelProfile: leadBot.modelProfile,
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
      });
    });

    return {
      userMessage,
      assistantMessageId: assistantMessage.id,
    };
  }

  abortTurn(spaceId: string, messageId?: string): boolean {
    const active = this.activeControllers.get(spaceId);
    if (!active) return false;
    if (messageId && active.messageId !== messageId) return false;
    active.controller.abort();
    return true;
  }

  retryAssistantMessage(spaceId: string, messageId: string): SpaceMessage {
    const existing = this.spaces.getMessage(messageId);
    if (!existing || existing.spaceId !== spaceId) {
      throw new Error(`未找到要重试的消息：${messageId}`);
    }
    if (existing.senderType !== "lead") {
      throw new Error("只能重试助手回复消息。");
    }
    const leadBot = this.spaces.ensureLeadBot(spaceId);
    const reset = this.spaces.updateMessageContent(messageId, "", {
      streaming: true,
    });
    if (!reset) {
      throw new Error(`重置消息失败：${messageId}`);
    }

    this.emitEvent({
      kind: "event",
      type: "message.updated",
      spaceId,
      message: reset,
    });

    const recent = this.spaces.listRecentMessages(spaceId, 30);
    const idx = recent.findIndex((m) => m.id === messageId);
    const prevUser =
      (idx > 0
        ? recent
            .slice(0, idx)
            .reverse()
            .find((m) => m.senderType === "user")
        : recent
            .slice()
            .reverse()
            .find((m) => m.senderType === "user")) ?? null;

    this.enqueueSpaceTurn(spaceId, async () => {
      await this.runLeadTurn({
        spaceId,
        leadBotId: leadBot.id,
        modelProfile: leadBot.modelProfile,
        userMessageId: prevUser?.id ?? messageId,
        assistantMessageId: messageId,
      });
    });

    return reset;
  }

  private enqueueSpaceTurn(spaceId: string, job: () => Promise<void>): void {
    const prev = this.spaceQueues.get(spaceId) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(job)
      .finally(() => {
        if (this.spaceQueues.get(spaceId) === next) {
          this.spaceQueues.delete(spaceId);
        }
      });
    this.spaceQueues.set(spaceId, next);
  }

  async waitForIdle(spaceId?: string): Promise<void> {
    if (spaceId) {
      await (this.spaceQueues.get(spaceId) ?? Promise.resolve());
      await this.contextEngine.waitForCompactions(spaceId);
      return;
    }
    await Promise.all(Array.from(this.spaceQueues.values()));
    await this.contextEngine.waitForCompactions();
  }

  private createLeadTools(params: {
    spaceId: string;
    leadBotId: string;
    userMessageId: string;
    onMemorySaved: (memory: SpaceMemory) => void;
    onTaskDispatched: (task: Task, botName: string) => void;
    onPendingCreated: (item: PendingItem) => void;
    onToolCall: (record: LeadToolCallRecord) => void;
  }): { tools: ToolSet; writeToolNames: string[] } {
    const writeToolNames: string[] = [];
    const topicNameById = new Map(
      this.spaces.listTopics(params.spaceId).map((t) => [t.id, t.name]),
    );

    const tools: ToolSet = {
      search_space_history: tool({
        description:
          "在当前空间的所有历史对话（包括已被滚动压缩归档的早期原话）中按关键词做全文检索，精准召回历史细节。",
        inputSchema: z.object({
          query: z.string().min(1).describe("检索关键词或短语"),
          limit: z.number().int().min(1).max(20).optional().default(8),
        }),
        execute: async ({ query, limit }) => {
          const matches = this.spaces.searchMessages(
            params.spaceId,
            query,
            limit ?? 8,
          );
          return {
            total: matches.length,
            matches: matches.map((m) => ({
              id: m.id,
              createdAt: m.createdAt,
              sender: m.senderType,
              topic: m.topicId ? topicNameById.get(m.topicId) ?? null : null,
              archived: Boolean(m.archivedInSummaryId),
              content: m.content,
            })),
          };
        },
      }),
      upsert_memory: tool({
        description:
          "将用户明确交代的重要决策、长期规则、偏好或联系人关系写入当前空间的 L3 长期记忆（用户可在界面直接查看与修改）。",
        inputSchema: z.object({
          category: z.enum(["fact", "decision", "contact", "preference", "rule"]),
          title: z.string().min(1).max(120).describe("简短标题"),
          content: z.string().min(1).max(1000).describe("具体记忆正文"),
          topicId: z.string().nullable().optional().describe("可选关联主题 ID"),
          pinned: z.boolean().optional().default(false),
        }),
        execute: async ({ category, title, content, topicId, pinned }) => {
          const saved = this.spaces.upsertMemory({
            spaceId: params.spaceId,
            topicId: topicId ?? null,
            category,
            title,
            content,
            pinned: pinned ?? false,
            sourceMessageId: params.userMessageId,
            updatedBy: "ai",
          });
          this.emitEvent({
            kind: "event",
            type: "memory.updated",
            spaceId: params.spaceId,
            memory: saved,
          });
          params.onMemorySaved(saved);
          return {
            ok: true,
            memoryId: saved.id,
            title: saved.title,
          };
        },
      }),
    };

    if (this.orchestrator) {
      const orchestrator = this.orchestrator;
      tools.dispatch_task = tool({
        description:
          "向空间内的专业 Bot（如工程师、事务专员）异步派发后台任务，主对话流立即释放不阻塞。仅在需要耗时排查、改代码、跑测试或深度梳理时使用。",
        inputSchema: z.object({
          targetBot: z
            .string()
            .min(1)
            .describe("目标专业 Bot 的 id、roleKey（如 engineer）或名称（如 工程师）"),
          title: z.string().min(1).max(120).describe("简短任务标题"),
          objective: z.string().min(1).max(2000).describe("清晰的任务目标与验收要求"),
          contextSummary: z.string().max(2000).optional().describe("相关空间上下文摘要"),
          topicId: z.string().nullable().optional(),
          workspaceDir: z.string().optional().describe("可选，指定绑定的本地工作区路径"),
        }),
        execute: async ({
          targetBot,
          title,
          objective,
          contextSummary,
          topicId,
          workspaceDir,
        }) => {
          const workers = this.spaces
            .listBots(params.spaceId)
            .filter((b) => !b.isLead);
          const needle = targetBot.trim().toLowerCase();
          const matched = workers.find(
            (b) =>
              b.id === targetBot ||
              b.roleKey.toLowerCase() === needle ||
              b.name.toLowerCase() === needle ||
              b.name.toLowerCase().includes(needle),
          );
          if (!matched) {
            return {
              ok: false,
              error: `未找到名为「${targetBot}」的专业成员。当前可用成员：${workers.map((w) => `${w.name}(${w.roleKey})`).join("、") || "无（请先在空间设置中添加专业成员）"}`,
            };
          }
          try {
            const task = orchestrator.dispatchTask({
              spaceId: params.spaceId,
              topicId: topicId ?? null,
              botId: matched.id,
              title,
              objective,
              contextSummary,
              workspaceDir,
            });
            params.onTaskDispatched(task, matched.name);
            return {
              ok: true,
              taskId: task.id,
              botName: matched.name,
              executorKind: matched.executorKind,
              status: task.status,
            };
          } catch (err) {
            return {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        },
      });

      tools.steer_task = tool({
        description: "向正在后台执行的异步任务补充要求或调整方向。",
        inputSchema: z.object({
          taskId: z.string().min(1),
          instruction: z.string().min(1).max(1000),
        }),
        execute: async ({ taskId, instruction }) => {
          try {
            await orchestrator.steerTask(taskId, instruction);
            return { ok: true, taskId };
          } catch (err) {
            return {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        },
      });

      tools.cancel_task = tool({
        description: "取消正在运行或等待中的异步后台任务。",
        inputSchema: z.object({
          taskId: z.string().min(1),
        }),
        execute: async ({ taskId }) => {
          try {
            const task = orchestrator.cancelTask(taskId);
            return { ok: true, taskId: task.id, status: task.status };
          } catch (err) {
            return {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            };
          }
        },
      });
    }

    if (this.plugins) {
      const plugins = this.plugins;
      tools.query_events = tool({
        description:
          "实时查询当前空间已采集入库的外部动态事件（支持 github / asana / email / whatsapp，支持关键词或 @ 符号检索）。仅含关注范围。WhatsApp 未读、跨群或最新消息请直接用 whatsapp_list_chats、whatsapp_get_messages 和 whatsapp_search_messages。",
        inputSchema: z.object({
          query: z.string().optional().describe("可选检索关键词（支持中文、英文及 @ 等符号）"),
          connectorId: z
            .enum(["github", "asana", "email", "whatsapp"])
            .optional(),
          onlyUrgent: z.boolean().optional(),
          limit: z.number().int().min(1).max(100).optional().default(25),
        }),
        execute: async ({ query, connectorId, onlyUrgent, limit }) => {
          const events = query?.trim()
            ? plugins.searchEvents(params.spaceId, query, {
                connectorId,
                limit: limit ?? 25,
              })
            : plugins.listEvents(params.spaceId, {
                connectorId,
                onlyUrgent,
                limit: limit ?? 25,
              });
          return {
            total: events.length,
            events: events.map((e) => ({
              id: e.id,
              source: e.connectorId,
              type: e.eventType,
              author: e.author,
              title: e.title,
              body: e.body.slice(0, 400),
              occurredAt: e.occurredAt,
              urgent: e.isUrgent,
              url: e.rawUrl,
            })),
          };
        },
      });
    }

    if (this.pluginHost) {
      const pluginHost = this.pluginHost;

      const executeWriteConnectorAction = async (
        toolName: string,
        connectorId: string,
        actionName: string,
        input: Record<string, unknown>,
        topicId?: string | null,
      ) => {
        try {
          const res = await pluginHost.invokeAction({
            spaceId: params.spaceId,
            botId: params.leadBotId,
            connectorId,
            actionName,
            input,
            topicId: topicId ?? null,
          });
          if (res.pendingItem) {
            params.onPendingCreated(res.pendingItem);
          }
          params.onToolCall({
            tool: toolName,
            ok: true,
            ...(res.pendingItem ? { pendingId: res.pendingItem.id } : {}),
          });
          return {
            ok: true,
            pendingId: res.pendingItem?.id,
            title: res.pendingItem?.title,
            status: "awaiting_user_approval",
            instruction:
              "系统已在界面中直接渲染可编辑的预览确认卡片与「确认发送/执行」按钮。请仅用 1-2 句简短提示用户核对并点击下方卡片按钮，不要重复粘贴全文，也不要让用户在输入框里回复“确认”。",
          };
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          params.onToolCall({ tool: toolName, ok: false, error });
          return {
            ok: false,
            error,
            instruction:
              "本次未能生成预览卡片。请根据 error 修正参数字段后重试，或在无法解决时如实告知用户原因；严禁声称预览卡片已生成。",
          };
        }
      };

      // Expose each bound connector's actions directly as first-class typed tools
      // so models reliably trigger function calling with exact parameter schemas.
      if (this.connectors) {
        const boundConnectorIds = Array.from(
          new Set(
            this.spaces
              .listScopes(params.spaceId)
              .filter((s) => s.enabled && s.connectorId !== "local-workspace")
              .map((s) => s.connectorId),
          ),
        );

        for (const connectorId of boundConnectorIds) {
          const def = this.connectors.get(connectorId);
          if (!def) continue;

          for (const action of def.actions) {
            const toolName = formatConnectorActionToolName(
              connectorId,
              action.name,
            );
            if (tools[toolName]) continue;

            if (action.riskLevel === "read") {
              tools[toolName] = tool({
                description: `[${def.displayName} · 只读] ${action.description}`,
                inputSchema: action.inputSchema,
                ...(connectorId === "whatsapp" && action.name === "get_image"
                  ? {
                      toModelOutput: ({ output }: { output: unknown }) => {
                        const parsed = z
                          .object({
                            output: z
                              .object({
                                image: z.object({
                                  data: z.string(),
                                  mimeType: z.literal("image/jpeg"),
                                }),
                              })
                              .passthrough(),
                          })
                          .safeParse(output);
                        if (!parsed.success)
                          return { type: "text" as const, value: JSON.stringify(output) };
                        const { image, ...metadata } = parsed.data.output;
                        return {
                          type: "content" as const,
                          value: [
                            { type: "text" as const, text: JSON.stringify(metadata) },
                            {
                              type: "file" as const,
                              mediaType: image.mimeType,
                              data: { type: "data" as const, data: image.data },
                            },
                          ],
                        };
                      },
                    }
                  : {}),
                execute: async (input) => {
                  try {
                    const res = await pluginHost.invokeAction({
                      spaceId: params.spaceId,
                      botId: params.leadBotId,
                      connectorId,
                      actionName: action.name,
                      input: (input ?? {}) as Record<string, unknown>,
                    });
                    params.onToolCall({ tool: toolName, ok: true });
                    return { ok: true, ...res };
                  } catch (err) {
                    const error =
                      err instanceof Error ? err.message : String(err);
                    params.onToolCall({ tool: toolName, ok: false, error });
                    return { ok: false, error };
                  }
                },
              });
            } else {
              writeToolNames.push(toolName);
              tools[toolName] = tool({
                description: `[${def.displayName} · 需预览卡片确认] ${action.description}。调用后会直接弹出可编辑的预览确认卡片与「确认发送/执行」按钮，绝不会静默外发；只要目标与内容明确请直接调用，不要先让用户打字回复“确认”。`,
                inputSchema: action.inputSchema,
                execute: async (input) =>
                  executeWriteConnectorAction(
                    toolName,
                    connectorId,
                    action.name,
                    (input ?? {}) as Record<string, unknown>,
                  ),
              });
            }
          }
        }
      }

      tools.read_plugin_detail = tool({
        description:
          "通用只读插件动作入口（优先直接调用具名只读工具如 whatsapp_get_messages / asana_list_my_tasks）。",
        inputSchema: z.object({
          connectorId: z.string().min(1),
          actionName: z.string().min(1),
          input: z.record(z.string(), z.unknown()).optional().default({}),
        }),
        execute: async ({ connectorId, actionName, input }) => {
          const callLabel = `read_plugin_detail(${connectorId}:${actionName})`;
          try {
            const res = await pluginHost.invokeAction({
              spaceId: params.spaceId,
              botId: params.leadBotId,
              connectorId,
              actionName,
              input: input ?? {},
            });
            params.onToolCall({ tool: callLabel, ok: true });
            return { ok: true, ...res };
          } catch (err) {
            const error = err instanceof Error ? err.message : String(err);
            params.onToolCall({ tool: callLabel, ok: false, error });
            return { ok: false, error };
          }
        },
      });

      tools.propose_action = tool({
        description:
          "通用外部写操作入口（优先直接调用具名工具如 email_send_email）。Core 会强制拦截并在界面渲染带可编辑正文与「确认发送/执行」按钮的预览卡片，绝不会静默外发。",
        inputSchema: z.object({
          connectorId: z.string().min(1),
          actionName: z.string().min(1),
          input: z.record(z.string(), z.unknown()),
          topicId: z.string().nullable().optional(),
        }),
        execute: async ({ connectorId, actionName, input, topicId }) =>
          executeWriteConnectorAction(
            `propose_action(${connectorId}:${actionName})`,
            connectorId,
            actionName,
            input,
            topicId,
          ),
      });
    }

    return { tools, writeToolNames };
  }

  private async runLeadTurn(params: {
    spaceId: string;
    leadBotId: string;
    modelProfile: "lead" | "worker_reasoning" | "worker_coding" | "utility";
    userMessageId: string;
    assistantMessageId: string;
  }): Promise<void> {
    this.spaces.setBotStatus(params.leadBotId, "busy");
    this.emitEvent({
      kind: "event",
      type: "bot.status_changed",
      spaceId: params.spaceId,
      botId: params.leadBotId,
      status: "busy",
    });

    let accumulated = "";
    let resolvedMeta: {
      binding: ModelProfileBinding;
      provider: ModelProviderConfig;
    } | null = null;
    const savedMemories: SpaceMemory[] = [];
    const dispatchedTasks: Array<{ task: Task; botName: string }> = [];
    const createdPendingItems: PendingItem[] = [];
    const toolCalls: LeadToolCallRecord[] = [];
    const abortController = new AbortController();
    this.activeControllers.set(params.spaceId, {
      messageId: params.assistantMessageId,
      controller: abortController,
    });

    try {
      const leadBot = this.spaces.getBot(params.leadBotId);
      const resolved = await this.gateway.resolveModel(
        params.modelProfile,
        leadBot?.executorConfig?.modelOverride,
      );
      resolvedMeta = {
        binding: resolved.binding,
        provider: resolved.provider,
      };

      const assembled = this.contextEngine.assembleLeadContext({
        spaceId: params.spaceId,
        excludeMessageId: params.assistantMessageId,
        providerKind: resolved.provider.kind,
        modelId: resolved.binding.modelId,
      });

      const { tools, writeToolNames } = this.createLeadTools({
        spaceId: params.spaceId,
        leadBotId: params.leadBotId,
        userMessageId: params.userMessageId,
        onMemorySaved: (mem) => {
          savedMemories.push(mem);
        },
        onTaskDispatched: (task, botName) => {
          dispatchedTasks.push({ task, botName });
        },
        onPendingCreated: (item) => {
          createdPendingItems.push(item);
        },
        onToolCall: (record) => {
          toolCalls.push(record);
        },
      });

      const streamOnce = async (
        messages: ModelMessage[],
        forceFirstStepTools?: string[],
      ): Promise<string> => {
        let text = "";
        for await (const delta of this.streamRunner({
          model: resolved.model,
          system: assembled.system,
          messages,
          tools,
          temperature: resolved.binding.temperature,
          abortSignal: abortController.signal,
          ...(forceFirstStepTools ? { forceFirstStepTools } : {}),
        })) {
          if (abortController.signal.aborted) {
            break;
          }
          text += delta;
          accumulated = text;
          this.emitEvent({
            kind: "event",
            type: "message.delta",
            spaceId: params.spaceId,
            messageId: params.assistantMessageId,
            delta,
          });
        }
        return text;
      };

      accumulated = await streamOnce(assembled.messages);

      // Guard against hallucinated approval cards: model claimed a preview card
      // is ready (or printed a structured send draft asking for confirmation)
      // without actually invoking any write tool to create one.
      if (
        !abortController.signal.aborted &&
        (writeToolNames.length > 0 || Boolean(tools.propose_action)) &&
        createdPendingItems.length === 0 &&
        looksLikeHallucinatedApprovalCard(accumulated) &&
        this.spaces.listOpenPendingItems(params.spaceId, 1).length === 0
      ) {
        const failedWrite = toolCalls.find((c) => !c.ok);
        const forcedToolList = [
          ...writeToolNames,
          ...(tools.propose_action ? ["propose_action"] : []),
        ];
        const toolHint =
          writeToolNames.length > 0
            ? writeToolNames.join(" / ")
            : "propose_action";
        const reset = this.spaces.updateMessageContent(
          params.assistantMessageId,
          "",
          { streaming: true },
        );
        if (reset) {
          this.emitEvent({
            kind: "event",
            type: "message.updated",
            spaceId: params.spaceId,
            message: reset,
          });
        }

        const correctiveMessages: ModelMessage[] = [
          ...assembled.messages,
          { role: "assistant", content: accumulated },
          {
            role: "user",
            content: failedWrite
              ? `[系统纠偏] 你刚才调用 ${failedWrite.tool} 失败了（${failedWrite.error ?? "参数错误"}），界面上并没有生成预览卡片。请修正参数立即调用 ${toolHint}，或如实说明失败原因，严禁谎称预览卡片已生成。`
              : `[系统纠偏] 你刚才没有调用任何工具，因此界面上没有任何预览确认卡片！请立刻调用对应的外部写操作工具（${toolHint}）生成真实的预览卡片；严禁仅用文字回复“请确认”或“点卡片确认”。`,
          },
        ];

        accumulated = await streamOnce(correctiveMessages, forcedToolList);

        if (
          !abortController.signal.aborted &&
          createdPendingItems.length === 0 &&
          looksLikeHallucinatedApprovalCard(accumulated)
        ) {
          accumulated = `${accumulated.trim()}\n\n> 系统提示：本轮未能成功触发预览卡片生成，请重试或检查目标会话是否已绑定到当前空间。`;
        }
      }

      const wasAborted = abortController.signal.aborted;
      if (!wasAborted && !accumulated.trim() && !createdPendingItems.length && !toolCalls.length) {
        throw new Error("模型没有返回正文，请重试或切换模型。");
      }
      const finalText =
        accumulated.trim().length > 0
          ? accumulated
          : wasAborted
            ? "（已停止生成）"
            : createdPendingItems.length > 0
              ? "已生成预览确认卡片，请核对后点击下方卡片中的确认按钮。"
              : "本轮工具调用已结束，模型未返回正文。";
      const savedMemory = savedMemories.at(-1) ?? null;
      const dispatched = dispatchedTasks.at(-1) ?? null;
      const completed = this.spaces.updateMessageContent(
        params.assistantMessageId,
        finalText,
        {
          streaming: false,
          ...(wasAborted ? { aborted: true } : {}),
          providerId: resolvedMeta.provider.id,
          providerName: resolvedMeta.provider.name,
          modelId: resolvedMeta.binding.modelId,
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
          ...(savedMemory
            ? {
                memoryNote: {
                  memoryId: savedMemory.id,
                  text: `已沉淀空间记忆：${savedMemory.title}`,
                },
              }
            : {}),
          ...(dispatched
            ? {
                trace: {
                  taskId: dispatched.task.id,
                  bot: dispatched.botName,
                  title: dispatched.task.title,
                  desc: "已在后台隔离上下文启动执行，点击查看轨迹",
                  tone: "info",
                },
              }
            : {}),
        },
      );

      if (completed) {
        this.emitEvent({
          kind: "event",
          type: "message.completed",
          spaceId: params.spaceId,
          message: completed,
        });
      }

      // Trigger background rolling compaction without blocking user reply
      void this.contextEngine.maybeScheduleCompaction(params.spaceId);
    } catch (err) {
      if (abortController.signal.aborted) {
        const finalText =
          accumulated.trim().length > 0 ? accumulated : "（已停止生成）";
        const completed = this.spaces.updateMessageContent(
          params.assistantMessageId,
          finalText,
          {
            streaming: false,
            aborted: true,
            ...(resolvedMeta
              ? {
                  providerId: resolvedMeta.provider.id,
                  providerName: resolvedMeta.provider.name,
                  modelId: resolvedMeta.binding.modelId,
                }
              : {}),
          },
        );
        if (completed) {
          this.emitEvent({
            kind: "event",
            type: "message.completed",
            spaceId: params.spaceId,
            message: completed,
          });
        }
        return;
      }

      const rawErrorMessage = err instanceof Error ? err.message : String(err);
      const userMsg = this.spaces.getMessage(params.userMessageId);
      const hasMediaAttachment = Boolean(
        userMsg?.attachments?.some(
          (a) => a.kind === "image" || a.mediaType === "application/pdf",
        ),
      );
      const looksLikeMultimodalUnsupported =
        hasMediaAttachment &&
        /(image|vision|multimodal|file|media_type|content.*part|unsupported.*type|invalid.*content)/i.test(
          rawErrorMessage,
        );
      const failure = describeModelError(err);
      const errorMessage = looksLikeMultimodalUnsupported && failure.code === "MODEL_EXECUTION_ERROR"
        ? "当前模型可能不支持图片或 PDF，请在模型设置中切换到支持附件的模型后重试。"
        : failure.message;
      const errorCode = failure.code;
      const persistedContent =
        accumulated.trim().length > 0 ? accumulated : errorMessage;

      this.spaces.updateMessageContent(params.assistantMessageId, persistedContent, {
        streaming: false,
        error: errorMessage,
        errorCode,
      });

      this.emitEvent({
        kind: "event",
        type: "message.failed",
        spaceId: params.spaceId,
        messageId: params.assistantMessageId,
        error: errorMessage,
        code: errorCode,
      });
    } finally {
      const active = this.activeControllers.get(params.spaceId);
      if (active?.messageId === params.assistantMessageId) {
        this.activeControllers.delete(params.spaceId);
      }
      this.spaces.setBotStatus(params.leadBotId, "idle");
      this.emitEvent({
        kind: "event",
        type: "bot.status_changed",
        spaceId: params.spaceId,
        botId: params.leadBotId,
        status: "idle",
      });
    }
  }
}
