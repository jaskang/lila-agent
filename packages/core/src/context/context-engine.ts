import type { ConnectorRegistry } from "@lila/plugins";
import type {
  ConnectorAction,
  MemoryCategory,
  MessageSummary,
  ModelProviderKind,
  ServerEvent,
  SpaceMemory,
  SpaceMessage,
  SpaceTopic,
} from "@lila/protocol";
import { generateText, type ModelMessage } from "ai";
import { z } from "zod";
import type { ModelGateway } from "../model/gateway.js";
import {
  buildMultimodalUserContent,
  type AttachmentRepository,
} from "../storage/attachments.js";
import type { PluginRepository } from "../storage/plugins.js";
import type { SpaceRepository } from "../storage/spaces.js";

export interface ContextEngineConfig {
  l3BudgetTokens: number;
  l2BudgetTokens: number;
  l1BudgetTokens: number;
  compactMessageThreshold: number;
  compactTokenThreshold: number;
  keepRecentMessages: number;
}

export const DEFAULT_CONTEXT_CONFIG: ContextEngineConfig = {
  l3BudgetTokens: 3500,
  l2BudgetTokens: 5000,
  l1BudgetTokens: 12000,
  compactMessageThreshold: 40,
  compactTokenThreshold: 12000,
  keepRecentMessages: 15,
};

export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  let otherCount = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjkCount += 1;
    } else {
      otherCount += 1;
    }
  }
  return Math.ceil(cjkCount * 1.5 + otherCount / 4);
}

const ExtractedMemorySchema = z.object({
  category: z.enum(["fact", "decision", "contact", "preference", "rule"]),
  title: z.string().min(1).max(120),
  content: z.string().min(1).max(1000),
  topicName: z.string().nullable().optional(),
});

const CompactionOutputSchema = z.object({
  summaryText: z.string().min(1).max(4000),
  keyDecisions: z.array(z.string().min(1).max(400)).max(12).default([]),
  memories: z.array(ExtractedMemorySchema).max(8).default([]),
});

export type CompactionOutput = z.infer<typeof CompactionOutputSchema>;

export interface CompactionRunInput {
  spaceName: string;
  topics: SpaceTopic[];
  existingMemories: SpaceMemory[];
  batch: SpaceMessage[];
  attempt: number;
  previousError?: string;
}

export type CompactionTextRunner = (input: CompactionRunInput) => Promise<string>;

export interface AssembledLeadContext {
  system: string;
  messages: ModelMessage[];
  stats: {
    l3MemoryCount: number;
    l2SummaryCount: number;
    l1MessageCount: number;
    estimatedTokens: number;
  };
}

export interface CompactionResult {
  summary: MessageSummary;
  upsertedMemories: SpaceMemory[];
  archivedCount: number;
  usedFallback: boolean;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  fact: "事实",
  decision: "关键决策",
  contact: "联系人",
  preference: "偏好",
  rule: "规则",
};

function formatConnectorActionSignature(
  connectorId: string,
  action: ConnectorAction,
): string {
  const toolName = `${connectorId}_${action.name}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  try {
    const schema = z.toJSONSchema(action.inputSchema, {
      unrepresentable: "any",
    }) as {
      type?: string;
      properties?: Record<string, unknown>;
      required?: string[];
    };
    const props = schema.properties ? Object.keys(schema.properties) : [];
    if (props.length === 0) {
      return `${toolName}({})`;
    }
    const requiredSet = new Set(schema.required ?? []);
    const fields = props.map((key) => (requiredSet.has(key) ? key : `${key}?`));
    return `${toolName}({ ${fields.join(", ")} })`;
  } catch {
    return toolName;
  }
}

function extractJsonCandidate(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function buildFallbackSummary(
  batch: SpaceMessage[],
  topicNameById: Map<string, string>,
): CompactionOutput {
  const byTopic = new Map<string, string[]>();
  for (const msg of batch) {
    const topicLabel = msg.topicId
      ? topicNameById.get(msg.topicId) ?? "通用"
      : "通用";
    const speaker = msg.senderType === "user" ? "用户" : "Lila";
    const attachmentNames =
      msg.attachments && msg.attachments.length > 0
        ? `[附件: ${msg.attachments.map((a) => a.name).join(", ")}]`
        : "";
    const combined = [msg.content.replace(/\s+/g, " ").trim(), attachmentNames]
      .filter(Boolean)
      .join(" ");
    const snippet = combined.slice(0, 120);
    if (!snippet) continue;
    const arr = byTopic.get(topicLabel) ?? [];
    arr.push(`${speaker}: ${snippet}`);
    byTopic.set(topicLabel, arr);
  }

  const lines: string[] = [];
  for (const [topicLabel, snippets] of byTopic.entries()) {
    const sample = snippets.slice(0, 4).join("；");
    lines.push(`[${topicLabel}] ${sample}`);
  }

  return {
    summaryText:
      lines.join("\n") ||
      `归档了 ${batch.length} 条历史对话（${batch[0]?.createdAt ?? ""} ~ ${batch.at(-1)?.createdAt ?? ""}）。`,
    keyDecisions: [],
    memories: [],
  };
}

export interface ContextEngineOptions {
  spaces: SpaceRepository;
  attachments?: AttachmentRepository;
  gateway: ModelGateway;
  connectors?: ConnectorRegistry;
  plugins?: PluginRepository;
  emitEvent: (event: ServerEvent) => void;
  config?: Partial<ContextEngineConfig>;
  compactionTextRunner?: CompactionTextRunner;
}

export class ContextEngine {
  private readonly spaces: SpaceRepository;
  private readonly attachments?: AttachmentRepository;
  private readonly gateway: ModelGateway;
  private readonly connectors?: ConnectorRegistry;
  private readonly plugins?: PluginRepository;
  private readonly emitEvent: (event: ServerEvent) => void;
  private readonly config: ContextEngineConfig;
  private readonly compactionTextRunner?: CompactionTextRunner;
  private readonly inflightCompactions = new Map<string, Promise<CompactionResult | null>>();

  constructor(options: ContextEngineOptions) {
    this.spaces = options.spaces;
    this.attachments = options.attachments;
    this.gateway = options.gateway;
    this.connectors = options.connectors;
    this.plugins = options.plugins;
    this.emitEvent = options.emitEvent;
    this.config = { ...DEFAULT_CONTEXT_CONFIG, ...options.config };
    this.compactionTextRunner = options.compactionTextRunner;
  }

  assembleLeadContext(params: {
    spaceId: string;
    excludeMessageId?: string;
    providerKind?: ModelProviderKind;
    modelId?: string;
  }): AssembledLeadContext {
    const space = this.spaces.get(params.spaceId);
    if (!space) {
      throw new Error(`Space not found: ${params.spaceId}`);
    }

    const leadBot = this.spaces.ensureLeadBot(params.spaceId);
    const topics = this.spaces.listTopics(params.spaceId);
    const bots = this.spaces.listBots(params.spaceId);
    const scopes = this.spaces.listScopes(params.spaceId).filter((s) => s.enabled);
    const workspaceDirs = scopes
      .filter((s) => s.connectorId === "local-workspace")
      .map((s) => s.scopeExternalId);
    const externalScopes = scopes.filter((s) => s.connectorId !== "local-workspace");
    const memories = this.spaces.listMemories(params.spaceId);
    const summaries = this.spaces.listSummaries(params.spaceId, 20);
    const activeTasks = this.spaces.listActiveAndRecentTasks(params.spaceId);
    const recentPendingItems = this.spaces.listRecentPendingItems(params.spaceId, 50);
    const openPendingItems = recentPendingItems
      .filter((item) => item.status === "pending")
      .slice(0, 15);
    const pendingStatusById = new Map(
      recentPendingItems.map((item) => [item.id, item.status]),
    );
    const unarchived = this.spaces.listUnarchivedMessages(params.spaceId);

    const topicNameById = new Map(topics.map((t) => [t.id, t.name]));

    const boundConnectorIds = Array.from(
      new Set(externalScopes.map((s) => s.connectorId)),
    );
    const connectorActionLines: string[] = [];
    let hasWriteConnectorActions = false;
    if (this.connectors && boundConnectorIds.length > 0) {
      for (const cid of boundConnectorIds) {
        const def = this.connectors.get(cid);
        if (!def || def.actions.length === 0) continue;
        const reads = def.actions
          .filter((a) => a.riskLevel === "read")
          .map((a) => formatConnectorActionSignature(cid, a));
        const writes = def.actions
          .filter((a) => a.riskLevel !== "read")
          .map((a) => formatConnectorActionSignature(cid, a));
        if (writes.length > 0) {
          hasWriteConnectorActions = true;
        }
        connectorActionLines.push(
          `  - ${cid}（${def.displayName}）：只读工具=[${reads.join(", ") || "无"}]；写入/预览卡片工具=[${writes.join(", ") || "无"}]${def.promptHint ? `。提示：${def.promptHint}` : ""}`,
        );
      }
    }

    const eventStats = this.plugins
      ? this.plugins.getEventStatsBySpace(params.spaceId)
      : [];
    const boundAccountIds = new Set(externalScopes.map((s) => s.accountId));
    const accountIdentityLines = this.plugins
      ? this.plugins
          .listAccountViews()
          .filter((acc) => boundAccountIds.has(acc.id))
          .map((acc) => {
            const selfLid =
              typeof acc.meta?.selfLid === "string" && acc.meta.selfLid
                ? ` (LID:${acc.meta.selfLid})`
                : "";
            return `${acc.connectorId}: ${acc.displayName}${selfLid}`;
          })
      : [];

    // L0: Identity, boundaries, topics, team directory
    const l0Parts: string[] = [
      leadBot.systemPrompt,
      "",
      "## 当前空间上下文（L0）",
      `- 空间名称：${space.name}`,
      space.description ? `- 空间说明：${space.description}` : "",
      `- 当前时间：${new Date().toLocaleString("zh-CN", { hour12: false })}`,
      topics.length > 0
        ? `- 空间内主题（Topics）：${topics.map((t) => `${t.name} (id:${t.id})`).join("、")}`
        : "- 空间内主题：暂无自定义主题",
      bots.length > 1
        ? `- 空间团队成员：${bots.map((b) => `${b.name}(id:${b.id}, role:${b.roleKey}, engine:${b.executorKind}, ${b.status})`).join("、")}`
        : "- 空间团队成员：仅总管 Lila",
      workspaceDirs.length > 0
        ? `- 已绑定本地工作区目录：${workspaceDirs.join("、")}`
        : "- 已绑定本地工作区目录：暂无",
      accountIdentityLines.length > 0
        ? `- 当前用户已绑定外部账号身份：${accountIdentityLines.join("、")}`
        : "",
      externalScopes.length > 0
        ? `- 已绑定外部数据源：${externalScopes.map((s) => `${s.connectorId}:${s.scopeName}(id:${s.scopeExternalId})`).join("、")}`
        : "",
      eventStats.length > 0
        ? `- 外部事件库实时统计（以此为准）：${eventStats.map((st) => `${st.connectorId}: ${st.count} 条${st.latestOccurredAt ? `（最新 ${st.latestOccurredAt.slice(0, 16).replace("T", " ")} UTC）` : ""}`).join("、")}`
        : "",
      connectorActionLines.length > 0
        ? `- 已绑定连接器可用动作（以此为准）：\n${connectorActionLines.join("\n")}`
        : "",
      externalScopes.length > 0
        ? "- 实时核实规则：外部事件库数量与连接器能力会随用户同步/升级动态变化。只要用户询问外部消息、任务、邮件、@提及或最新动态，必须先调用 `query_events` 或 `read_plugin_detail` 重新查询当前真实数据，严禁沿用旧对话里“0 条 / 无只读权限 / 读不到”的历史结论。"
        : "",
      hasWriteConnectorActions
        ? "- 外部写操作与确认卡片规则：当用户明确要发送消息、发邮件或执行外部写操作且目标与内容已确定时，**必须实际调用对应的写入/预览卡片工具**（如 `whatsapp_send_message` / `email_send_email` 等，也可使用 `propose_action`），由系统弹出可编辑的预览确认卡片；严禁先在聊天里发纯文本草稿并要求用户打字回复“确认”，也严禁不调用工具就口头声称“预览/卡片已生成”或“点卡片确认”。若工具返回 `ok: false`，应修正参数重试或如实说明失败原因。卡片生成成功后，仅用 1-2 句简短提示用户点击下方卡片的「确认发送」按钮，不要要求用户在输入框回复“确认”，也不要重复粘贴整段正文。"
        : "",
    ].filter(Boolean);

    // L3: Long-term structured memories (always injected first within budget)
    const l3Lines: string[] = [];
    let l3Tokens = 0;
    let l3MemoryCount = 0;
    for (const mem of memories) {
      const topicLabel = mem.topicId
        ? topicNameById.get(mem.topicId) ?? "通用"
        : "通用";
      const pinMark = mem.pinned ? "[置顶] " : "";
      const line = `- ${pinMark}[${topicLabel}/${CATEGORY_LABELS[mem.category]}] ${mem.title}：${mem.content}`;
      const lineTokens = estimateTokens(line) + 4;
      if (l3Tokens + lineTokens > this.config.l3BudgetTokens) {
        break;
      }
      l3Lines.push(line);
      l3Tokens += lineTokens;
      l3MemoryCount += 1;
    }

    // L2: Rolling archived summaries + active tasks whiteboard
    const selectedSummaries: MessageSummary[] = [];
    let l2Tokens = 0;
    for (let i = summaries.length - 1; i >= 0; i -= 1) {
      const sum = summaries[i]!;
      const topicLabels = sum.topicIds
        .map((tid) => topicNameById.get(tid))
        .filter((name): name is string => Boolean(name));
      const block = [
        `### 历史归档段（${sum.createdAt.slice(0, 16).replace("T", " ")}${topicLabels.length > 0 ? ` · ${topicLabels.join("/")}` : ""}）`,
        sum.summaryText,
        sum.keyDecisions.length > 0
          ? `关键结论：${sum.keyDecisions.join("；")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      const blockTokens = estimateTokens(block) + 8;
      if (l2Tokens + blockTokens > this.config.l2BudgetTokens) {
        break;
      }
      selectedSummaries.unshift(sum);
      l2Tokens += blockTokens;
    }

    const l2Lines: string[] = [];
    for (const sum of selectedSummaries) {
      const topicLabels = sum.topicIds
        .map((tid) => topicNameById.get(tid))
        .filter((name): name is string => Boolean(name));
      l2Lines.push(
        `### 归档摘要（${sum.createdAt.slice(0, 16).replace("T", " ")}${topicLabels.length > 0 ? ` · ${topicLabels.join("/")}` : ""}）`,
      );
      l2Lines.push(sum.summaryText);
      if (sum.keyDecisions.length > 0) {
        l2Lines.push(`- 关键决策：${sum.keyDecisions.join("；")}`);
      }
    }

    if (activeTasks.length > 0) {
      l2Lines.push("### 活跃与近期任务状态");
      for (const task of activeTasks) {
        l2Lines.push(
          `- [${task.status}] ${task.title}${task.progressText ? `（${task.progressText}）` : ""}${task.resultSummary ? `：${task.resultSummary}` : ""}`,
        );
      }
    }

    if (openPendingItems.length > 0) {
      l2Lines.push("### 当前待用户点击确认的预览卡片（Pending）");
      for (const item of openPendingItems) {
        l2Lines.push(
          `- [pending id:${item.id}] ${item.title}（${item.createdAt.slice(0, 16).replace("T", " ")} UTC）`,
        );
      }
      l2Lines.push(
        "- 处理说明：上述卡片已在界面渲染，等待用户点击卡片上的「确认发送/执行」或「驳回」按钮。若用户在输入框仅回复“确认/发吧/好的”而未修改内容，不要重复调用 propose_action，直接提醒用户点击上方对应卡片中的确认按钮即可；仅当用户明确要求修改正文或更换目标时，才用新内容重新调用 propose_action。",
      );
    }

    const systemSections: string[] = [l0Parts.join("\n")];
    if (l3Lines.length > 0) {
      systemSections.push(
        `## 空间长期记忆（L3，最高优先级，若与旧对话冲突以本区为准）\n${l3Lines.join("\n")}`,
      );
    }
    if (l2Lines.length > 0) {
      systemSections.push(
        `## 历史滚动归档摘要与任务动态（L2）\n${l2Lines.join("\n")}`,
      );
    }
    const system = systemSections.join("\n\n");

    // L1: Recent unarchived messages within token budget
    const eligible = unarchived.filter((msg) => {
      if (msg.id === params.excludeMessageId) return false;
      const hasAttachments = (msg.attachments?.length ?? 0) > 0;
      if (!msg.content.trim() && !hasAttachments) return false;
      if (msg.meta?.error || msg.meta?.streaming === true) return false;
      return (
        msg.senderType === "user" ||
        msg.senderType === "lead" ||
        msg.senderType === "worker"
      );
    });

    const selectedL1: SpaceMessage[] = [];
    let l1Tokens = 0;
    for (let i = eligible.length - 1; i >= 0; i -= 1) {
      const msg = eligible[i]!;
      const attachmentOverhead = (msg.attachments?.length ?? 0) * 160;
      const tokens = estimateTokens(msg.content) + attachmentOverhead + 10;
      if (selectedL1.length > 0 && l1Tokens + tokens > this.config.l1BudgetTokens) {
        break;
      }
      selectedL1.unshift(msg);
      l1Tokens += tokens;
    }

    // Only inline full binary/text attachment payloads for the most recent 4 messages with attachments
    const payloadAttachmentMessageIds = new Set<string>();
    for (let i = selectedL1.length - 1; i >= 0; i -= 1) {
      const msg = selectedL1[i]!;
      if (msg.senderType === "user" && msg.attachments && msg.attachments.length > 0) {
        payloadAttachmentMessageIds.add(msg.id);
        if (payloadAttachmentMessageIds.size >= 4) break;
      }
    }

    const resolveAttachmentPayload = this.attachments
      ? (id: string) => {
          const record = this.attachments?.get(id);
          if (!record || record.spaceId !== params.spaceId) return null;
          const data = this.attachments?.readBytes(record);
          if (!data) return null;
          return { record, data };
        }
      : undefined;

    const messages: ModelMessage[] = selectedL1.map((msg, idx) => {
      const topicName = msg.topicId ? topicNameById.get(msg.topicId) : undefined;
      const prefix =
        topicName && msg.senderType === "user" ? `[主题:${topicName}] ` : "";
      if (msg.senderType === "user") {
        const userText = `${prefix}${msg.content}`;
        if (msg.attachments && msg.attachments.length > 0) {
          return {
            role: "user",
            content: buildMultimodalUserContent({
              text: userText,
              attachments: msg.attachments,
              includePayloads: payloadAttachmentMessageIds.has(msg.id),
              providerKind: params.providerKind,
              modelId: params.modelId,
              resolveAttachment: resolveAttachmentPayload,
            }),
          };
        }
        return { role: "user", content: userText };
      }
      if (msg.kind === "pending_notice") {
        const pendingId =
          typeof msg.meta?.pendingId === "string" ? msg.meta.pendingId : null;
        const status = pendingId ? pendingStatusById.get(pendingId) : undefined;
        const statusLabel =
          status === "approved" || status === "edited_approved"
            ? "用户已确认并执行"
            : status === "rejected"
              ? "用户已驳回"
              : status === "expired"
                ? "已过期"
                : "待用户点击确认";
        return {
          role: "assistant",
          content: `[系统确认卡片 · ${statusLabel}] ${msg.content}`,
        };
      }
      const rawToolCalls = Array.isArray(msg.meta?.toolCalls)
        ? (msg.meta.toolCalls as Array<{ tool?: unknown; ok?: unknown }>)
        : [];
      const toolSummary = rawToolCalls
        .filter((c) => typeof c?.tool === "string")
        .map((c) => `${String(c.tool)}(${c.ok === false ? "error" : "ok"})`)
        .join(", ");
      const nextMsg = selectedL1[idx + 1];
      const normalizedText = msg.content.replace(/[「」『』“”"'`*_（）()【】\[\]]/g, "");
      const isLegacyHallucinatedCard =
        !toolSummary &&
        nextMsg?.kind !== "pending_notice" &&
        /(预览(?:卡片)?已生成|点(?:击)?(?:下方|上方)?卡片.{0,8}(?:确认|发送)|点确认即发出|请确认这条预览)/.test(
          normalizedText,
        );
      const assistantContent = toolSummary
        ? `[已调用工具: ${toolSummary}]\n${msg.content}`
        : isLegacyHallucinatedCard
          ? `${msg.content}\n[注：此历史回复未调用工具，界面上并未生成卡片；下次必须实际调用工具]`
          : msg.content;
      return { role: "assistant", content: assistantContent };
    });

    const totalEstimated = estimateTokens(system) + l1Tokens;

    return {
      system,
      messages,
      stats: {
        l3MemoryCount,
        l2SummaryCount: selectedSummaries.length,
        l1MessageCount: selectedL1.length,
        estimatedTokens: totalEstimated,
      },
    };
  }

  shouldCompact(spaceId: string): boolean {
    const unarchived = this.listCompactableMessages(spaceId);
    if (unarchived.length <= this.config.keepRecentMessages) {
      return false;
    }
    if (unarchived.length >= this.config.compactMessageThreshold) {
      return true;
    }
    const totalTokens = unarchived.reduce(
      (sum, msg) => sum + estimateTokens(msg.content) + 8,
      0,
    );
    return totalTokens >= this.config.compactTokenThreshold;
  }

  maybeScheduleCompaction(spaceId: string): Promise<CompactionResult | null> {
    if (!this.shouldCompact(spaceId)) {
      return Promise.resolve(null);
    }
    const existing = this.inflightCompactions.get(spaceId);
    if (existing) {
      return existing;
    }
    const promise = this.compactSpace(spaceId)
      .catch(() => null)
      .finally(() => {
        if (this.inflightCompactions.get(spaceId) === promise) {
          this.inflightCompactions.delete(spaceId);
        }
      });
    this.inflightCompactions.set(spaceId, promise);
    return promise;
  }

  async waitForCompactions(spaceId?: string): Promise<void> {
    if (spaceId) {
      await (this.inflightCompactions.get(spaceId) ?? Promise.resolve());
      return;
    }
    await Promise.all(Array.from(this.inflightCompactions.values()));
  }

  async compactSpace(spaceId: string): Promise<CompactionResult | null> {
    const space = this.spaces.get(spaceId);
    if (!space) return null;

    const unarchived = this.listCompactableMessages(spaceId);
    if (unarchived.length <= this.config.keepRecentMessages) {
      return null;
    }

    const batch = unarchived.slice(
      0,
      unarchived.length - this.config.keepRecentMessages,
    );
    if (batch.length === 0) {
      return null;
    }

    const topics = this.spaces.listTopics(spaceId);
    const existingMemories = this.spaces.listMemories(spaceId);
    const topicNameById = new Map(topics.map((t) => [t.id, t.name]));
    const topicIdByName = new Map(
      topics.map((t) => [t.name.toLowerCase(), t.id]),
    );

    const { output, usedFallback } = await this.generateCompactionWithRetry({
      spaceName: space.name,
      topics,
      existingMemories,
      batch,
      topicNameById,
    });

    const topicIds = Array.from(
      new Set(
        batch
          .map((m) => m.topicId)
          .filter((id): id is string => Boolean(id)),
      ),
    );

    const summary = this.spaces.createSummaryAndArchiveMessages({
      spaceId,
      topicIds,
      firstMessageId: batch[0]!.id,
      lastMessageId: batch.at(-1)!.id,
      messageIds: batch.map((m) => m.id),
      summaryText: output.summaryText,
      keyDecisions: output.keyDecisions,
      relatedTaskIds: [],
    });

    this.emitEvent({
      kind: "event",
      type: "summary.created",
      spaceId,
      summary,
    });

    const upsertedMemories: SpaceMemory[] = [];
    const lastMessageId = batch.at(-1)?.id ?? null;
    for (const candidate of output.memories) {
      const matchedTopicId = candidate.topicName
        ? topicIdByName.get(candidate.topicName.trim().toLowerCase()) ?? null
        : topicIds.length === 1
          ? topicIds[0]!
          : null;

      const memory = this.spaces.upsertMemory({
        spaceId,
        topicId: matchedTopicId,
        category: candidate.category,
        title: candidate.title,
        content: candidate.content,
        sourceMessageId: lastMessageId,
        updatedBy: "ai",
      });
      upsertedMemories.push(memory);
      this.emitEvent({
        kind: "event",
        type: "memory.updated",
        spaceId,
        memory,
      });
    }

    return {
      summary,
      upsertedMemories,
      archivedCount: batch.length,
      usedFallback,
    };
  }

  private listCompactableMessages(spaceId: string): SpaceMessage[] {
    return this.spaces
      .listUnarchivedMessages(spaceId)
      .filter(
        (m) =>
          (m.content.trim().length > 0 || (m.attachments?.length ?? 0) > 0) &&
          m.meta?.streaming !== true &&
          !m.meta?.error,
      );
  }

  private async generateCompactionWithRetry(params: {
    spaceName: string;
    topics: SpaceTopic[];
    existingMemories: SpaceMemory[];
    batch: SpaceMessage[];
    topicNameById: Map<string, string>;
  }): Promise<{ output: CompactionOutput; usedFallback: boolean }> {
    let previousError: string | undefined;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const rawText = this.compactionTextRunner
          ? await this.compactionTextRunner({
              spaceName: params.spaceName,
              topics: params.topics,
              existingMemories: params.existingMemories,
              batch: params.batch,
              attempt,
              previousError,
            })
          : await this.runModelCompaction({
              spaceName: params.spaceName,
              topics: params.topics,
              existingMemories: params.existingMemories,
              batch: params.batch,
              topicNameById: params.topicNameById,
              previousError,
            });

        const parsedJson = JSON.parse(extractJsonCandidate(rawText)) as unknown;
        const validated = CompactionOutputSchema.safeParse(parsedJson);
        if (validated.success) {
          return { output: validated.data, usedFallback: false };
        }
        previousError = validated.error.message;
      } catch (err) {
        previousError = err instanceof Error ? err.message : String(err);
      }
    }

    return {
      output: buildFallbackSummary(params.batch, params.topicNameById),
      usedFallback: true,
    };
  }

  private async runModelCompaction(params: {
    spaceName: string;
    topics: SpaceTopic[];
    existingMemories: SpaceMemory[];
    batch: SpaceMessage[];
    topicNameById: Map<string, string>;
    previousError?: string;
  }): Promise<string> {
    let resolved;
    try {
      resolved = await this.gateway.resolveModel("utility");
    } catch {
      resolved = await this.gateway.resolveModel("lead");
    }

    const transcript = params.batch
      .map((m) => {
        const topic = m.topicId ? params.topicNameById.get(m.topicId) : null;
        const role = m.senderType === "user" ? "用户" : "Lila";
        const attText =
          m.attachments && m.attachments.length > 0
            ? ` [附件: ${m.attachments.map((a) => a.name).join(", ")}]`
            : "";
        return `[${m.createdAt.slice(0, 16)}${topic ? ` | ${topic}` : ""}] ${role}: ${m.content}${attText}`;
      })
      .join("\n");

    const existingMemList = params.existingMemories
      .slice(0, 20)
      .map((m) => `- (${m.category}) ${m.title}: ${m.content}`)
      .join("\n");

    const prompt = [
      `请将空间「${params.spaceName}」以下早期对话归档为结构化 JSON，不要输出任何额外说明或 Markdown 以外的文字。`,
      `已知主题：${params.topics.map((t) => t.name).join("、") || "无"}`,
      existingMemList ? `已有长期记忆（若无变化无需重复提炼）：\n${existingMemList}` : "",
      "输出 JSON Schema：",
      `{
  "summaryText": "按主题清晰归纳本段对话的核心进展、讨论要点与未完事项（中文，150~400字）",
  "keyDecisions": ["关键决策或底线日期1", "关键决策2"],
  "memories": [
    {
      "category": "fact | decision | contact | preference | rule",
      "title": "简短标题（<=30字）",
      "content": "值得长期记住的具体事实、决策、联系人或规则",
      "topicName": "所属主题名称或 null"
    }
  ]
}`,
      params.previousError
        ? `上一次输出未通过校验，请修复后严格输出合法 JSON：${params.previousError}`
        : "",
      "--- 待归档对话 ---",
      transcript,
    ]
      .filter(Boolean)
      .join("\n\n");

    const result = await generateText({
      model: resolved.model,
      prompt,
      temperature: 0.2,
    });
    return result.text;
  }
}
