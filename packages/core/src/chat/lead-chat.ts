import type {
  ModelProfileBinding,
  ModelProviderConfig,
  ServerEvent,
  SpaceMemory,
  SpaceMessage,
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
  MissingModelSecretError,
  type ModelGateway,
} from "../model/gateway.js";
import type { SpaceRepository } from "../storage/spaces.js";

export interface LeadStreamParams {
  model: LanguageModel;
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  temperature?: number;
  abortSignal?: AbortSignal;
}

export type LeadStreamRunner = (params: LeadStreamParams) => AsyncIterable<string>;

async function* defaultStreamRunner(params: LeadStreamParams): AsyncIterable<string> {
  const result = streamText({
    model: params.model,
    system: params.system,
    messages: params.messages,
    tools: params.tools,
    stopWhen: stepCountIs(5),
    temperature: params.temperature,
    abortSignal: params.abortSignal,
  });

  for await (const chunk of result.textStream) {
    if (chunk) {
      yield chunk;
    }
  }
}

export interface LeadChatServiceOptions {
  spaces: SpaceRepository;
  gateway: ModelGateway;
  contextEngine: ContextEngine;
  emitEvent: (event: ServerEvent) => void;
  streamRunner?: LeadStreamRunner;
}

export class LeadChatService {
  private readonly spaces: SpaceRepository;
  private readonly gateway: ModelGateway;
  private readonly contextEngine: ContextEngine;
  private readonly emitEvent: (event: ServerEvent) => void;
  private readonly streamRunner: LeadStreamRunner;
  private readonly spaceQueues = new Map<string, Promise<void>>();

  constructor(options: LeadChatServiceOptions) {
    this.spaces = options.spaces;
    this.gateway = options.gateway;
    this.contextEngine = options.contextEngine;
    this.emitEvent = options.emitEvent;
    this.streamRunner = options.streamRunner ?? defaultStreamRunner;
  }

  sendUserMessage(input: {
    spaceId: string;
    topicId?: string | null;
    content: string;
  }): { userMessage: SpaceMessage; assistantMessageId: string } {
    const space = this.spaces.get(input.spaceId);
    if (!space) {
      throw new Error(`Space not found: ${input.spaceId}`);
    }

    const leadBot = this.spaces.ensureLeadBot(input.spaceId);

    const userMessage = this.spaces.appendMessage({
      spaceId: input.spaceId,
      topicId: input.topicId ?? null,
      senderType: "user",
      senderBotId: null,
      kind: "chat",
      content: input.content,
    });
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
    userMessageId: string;
    onMemorySaved: (memory: SpaceMemory) => void;
  }): ToolSet {
    const topicNameById = new Map(
      this.spaces.listTopics(params.spaceId).map((t) => [t.id, t.name]),
    );

    return {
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

    try {
      const resolved = await this.gateway.resolveModel(params.modelProfile);
      resolvedMeta = {
        binding: resolved.binding,
        provider: resolved.provider,
      };

      const assembled = this.contextEngine.assembleLeadContext({
        spaceId: params.spaceId,
        excludeMessageId: params.assistantMessageId,
      });

      const tools = this.createLeadTools({
        spaceId: params.spaceId,
        userMessageId: params.userMessageId,
        onMemorySaved: (mem) => {
          savedMemories.push(mem);
        },
      });

      for await (const delta of this.streamRunner({
        model: resolved.model,
        system: assembled.system,
        messages: assembled.messages,
        tools,
        temperature: resolved.binding.temperature,
      })) {
        accumulated += delta;
        this.emitEvent({
          kind: "event",
          type: "message.delta",
          spaceId: params.spaceId,
          messageId: params.assistantMessageId,
          delta,
        });
      }

      const finalText =
        accumulated.trim().length > 0 ? accumulated : "（模型返回了空内容）";
      const savedMemory = savedMemories.at(-1) ?? null;
      const completed = this.spaces.updateMessageContent(
        params.assistantMessageId,
        finalText,
        {
          streaming: false,
          providerId: resolvedMeta.provider.id,
          providerName: resolvedMeta.provider.name,
          modelId: resolvedMeta.binding.modelId,
          ...(savedMemory
            ? {
                memoryNote: {
                  memoryId: savedMemory.id,
                  text: `已沉淀空间记忆：${savedMemory.title}`,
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
      const errorMessage = err instanceof Error ? err.message : String(err);
      const errorCode =
        err instanceof MissingModelSecretError ? err.code : "MODEL_EXECUTION_ERROR";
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
