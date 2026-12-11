import { randomUUID } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { basename, resolve as resolvePath } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  Bot,
  BotExecutorConfig,
  BotExecutorKind,
  BotStatus,
  ExternalEventRecord,
  MemoryCategory,
  MessageAttachment,
  MessageKind,
  MessageSenderType,
  MessageSummary,
  ModelProfileKey,
  PendingExecutionResult,
  PendingItem,
  PendingKind,
  PendingStatus,
  Space,
  SpaceArtifact,
  SpaceMemory,
  SpaceMessage,
  SpaceScheduleRecord,
  SpaceScope,
  SpaceSnapshot,
  SpaceTopic,
  Task,
  TaskStatus,
} from "@lila/protocol";

interface SpaceRow {
  id: string;
  name: string;
  template_id: string | null;
  description: string | null;
  archived_at: string | null;
  created_at: string;
}

interface TopicRow {
  id: string;
  space_id: string;
  name: string;
  color: string;
  description: string | null;
  status: "active" | "archived";
}

interface BotRow {
  id: string;
  space_id: string;
  role_key: string;
  name: string;
  is_lead: number;
  system_prompt: string;
  model_profile: ModelProfileKey;
  executor_kind: BotExecutorKind;
  executor_config_json: string;
  status: BotStatus;
}

interface MessageRow {
  id: string;
  space_id: string;
  topic_id: string | null;
  sender_type: MessageSenderType;
  sender_bot_id: string | null;
  kind: MessageKind;
  content: string;
  meta_json: string | null;
  archived_in_summary_id: string | null;
  created_at: string;
}

interface SummaryRow {
  id: string;
  space_id: string;
  topic_ids_json: string;
  first_message_id: string;
  last_message_id: string;
  summary_text: string;
  key_decisions_json: string;
  related_task_ids_json: string;
  created_at: string;
}

interface TaskRow {
  id: string;
  space_id: string;
  topic_id: string | null;
  bot_id: string;
  title: string;
  external_session_id: string | null;
  status: TaskStatus;
  progress_text: string | null;
  result_summary: string | null;
  error_text: string | null;
  created_at: string;
  finished_at: string | null;
}

interface PendingRow {
  id: string;
  space_id: string;
  topic_id: string | null;
  task_id: string | null;
  bot_id: string;
  kind: PendingKind;
  title: string;
  preview_json: string;
  status: PendingStatus;
  execution_result_json: string | null;
  created_at: string;
}

interface MemoryRow {
  id: string;
  space_id: string;
  topic_id: string | null;
  category: MemoryCategory;
  title: string;
  content: string;
  pinned: number;
  source_message_id: string | null;
  updated_by: "ai" | "user";
  updated_at: string;
}

interface ScopeRow {
  id: string;
  space_id: string;
  account_id: string;
  connector_id: string;
  topic_id: string | null;
  scope_external_id: string;
  scope_name: string;
  scope_type: string;
  permissions_json: string;
  urgent_rules_json: string;
}

interface ArtifactRow {
  id: string;
  space_id: string;
  topic_id: string | null;
  task_id: string | null;
  kind: "markdown" | "git_diff" | "file";
  title: string;
  file_path: string;
  meta_json: string;
  created_at: string;
}

const DEFAULT_LEAD_SYSTEM_PROMPT = [
  "你是 Lila，当前永续 AI 空间内的总管助理。",
  "请使用清晰、简洁、直接的中文回复用户（除非用户明确要求其他语言）。",
  "围绕当前空间的上下文持续协作：先直接给结论或可执行建议，不堆砌客套。",
  "当用户问及早期已被归档的历史细节时，主动调用 search_space_history 工具检索原话，不要臆造。",
  "当用户明确交代长期规则、偏好、重要决策或关键联系人信息时，主动调用 upsert_memory 工具沉淀到空间长期记忆。",
].join("\n");

interface SpaceTemplateDef {
  description: string;
  topics: Array<{ name: string; color: string; description: string }>;
  extraBots?: Array<{
    roleKey: string;
    name: string;
    systemPrompt: string;
    modelProfile: ModelProfileKey;
    executorKind: BotExecutorKind;
  }>;
}

const SPACE_TEMPLATES: Record<string, SpaceTemplateDef> = {
  "work-default": {
    description: "把日常工作里的消息、待办和代码交给 Lila 一起打理。",
    topics: [{ name: "日常通用", color: "#3b82f6", description: "默认通用主题" }],
  },
  personal: {
    description: "个人生活、阅读笔记与私密事务，与工作空间完全隔离。",
    topics: [
      { name: "日常事务", color: "#3b82f6", description: "个人日常提醒与记录" },
      { name: "学习与笔记", color: "#10b981", description: "资料整理与长期知识沉淀" },
    ],
  },
  "client-delivery": {
    description: "外部客户交付与沟通边界，聚焦需求跟进、排期同步与邮件确认。",
    topics: [
      { name: "需求跟进", color: "#f59e0b", description: "客户需求与变更确认" },
      { name: "交付排期", color: "#3b82f6", description: "里程碑与上线节奏" },
    ],
    extraBots: [
      {
        roleKey: "ops",
        name: "事务专员",
        systemPrompt: "负责梳理跨源事务、整理客户跟进清单与排期冲突。",
        modelProfile: "worker_reasoning",
        executorKind: "builtin",
      },
    ],
  },
  "deep-tech": {
    description: "免打扰技术攻坚空间，聚焦代码仓库改造、架构排查与测试验证。",
    topics: [
      { name: "架构改造", color: "#3b82f6", description: "设计与重构议题" },
      { name: "缺陷排查", color: "#ef4444", description: "Bug 定位与修复记录" },
    ],
    extraBots: [
      {
        roleKey: "engineer",
        name: "工程师",
        systemPrompt: "负责在绑定本地工作区中排查代码、修改实现并运行测试。",
        modelProfile: "worker_coding",
        executorKind: "pi_coding",
      },
    ],
  },
};

export function normalizeForFts(text: string): string {
  return text
    .replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu, " $1 ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildFtsQuery(query: string): string {
  const normalized = normalizeForFts(query).replace(/"/g, " ");
  if (!normalized) return "";
  return normalized
    .split(" ")
    .filter(Boolean)
    .map((token) => `"${token}"`)
    .join(" ");
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapSpaceRow(row: SpaceRow): Space {
  return {
    id: row.id,
    name: row.name,
    templateId: row.template_id,
    description: row.description,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
  };
}

function mapTopicRow(row: TopicRow): SpaceTopic {
  return {
    id: row.id,
    spaceId: row.space_id,
    name: row.name,
    color: row.color,
    description: row.description,
    status: row.status,
  };
}

function mapBotRow(row: BotRow): Bot {
  const parsedConfig = safeParseJson<BotExecutorConfig | null>(
    row.executor_config_json,
    null,
  );
  const hasConfigKeys = parsedConfig && Object.keys(parsedConfig).length > 0;
  return {
    id: row.id,
    spaceId: row.space_id,
    roleKey: row.role_key,
    name: row.name,
    isLead: row.is_lead === 1,
    systemPrompt: row.system_prompt,
    modelProfile: row.model_profile,
    executorKind: row.executor_kind,
    executorConfig: hasConfigKeys ? parsedConfig : null,
    status: row.status,
  };
}

function extractMessageAttachments(
  meta: Record<string, unknown> | null,
): MessageAttachment[] | undefined {
  const raw = meta?.attachments;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const list: MessageAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.id !== "string" ||
      typeof obj.name !== "string" ||
      typeof obj.mediaType !== "string" ||
      typeof obj.size !== "number"
    ) {
      continue;
    }
    list.push({
      id: obj.id,
      name: obj.name,
      mediaType: obj.mediaType,
      size: obj.size,
      kind: obj.kind === "image" ? "image" : "file",
    });
  }
  return list.length > 0 ? list : undefined;
}

function mapMessageRow(row: MessageRow): SpaceMessage {
  const meta = safeParseJson<Record<string, unknown> | null>(row.meta_json, null);
  const attachments = extractMessageAttachments(meta);
  return {
    id: row.id,
    spaceId: row.space_id,
    topicId: row.topic_id,
    senderType: row.sender_type,
    senderBotId: row.sender_bot_id,
    kind: row.kind,
    content: row.content,
    ...(attachments ? { attachments } : {}),
    meta,
    archivedInSummaryId: row.archived_in_summary_id,
    createdAt: row.created_at,
  };
}

function mapSummaryRow(row: SummaryRow): MessageSummary {
  return {
    id: row.id,
    spaceId: row.space_id,
    topicIds: safeParseJson<string[]>(row.topic_ids_json, []),
    firstMessageId: row.first_message_id,
    lastMessageId: row.last_message_id,
    summaryText: row.summary_text,
    keyDecisions: safeParseJson<string[]>(row.key_decisions_json, []),
    relatedTaskIds: safeParseJson<string[]>(row.related_task_ids_json, []),
    createdAt: row.created_at,
  };
}

function mapTaskRow(row: TaskRow): Task {
  return {
    id: row.id,
    spaceId: row.space_id,
    topicId: row.topic_id,
    botId: row.bot_id,
    title: row.title,
    externalSessionId: row.external_session_id,
    status: row.status,
    progressText: row.progress_text,
    resultSummary: row.result_summary,
    errorText: row.error_text,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

function parsePendingExecutionResult(
  raw: string | null | undefined,
): PendingExecutionResult | null {
  const parsed = safeParseJson<Record<string, unknown> | null>(raw ?? null, null);
  if (!parsed || typeof parsed !== "object") return null;
  const rawStatus = parsed.status;
  const status =
    rawStatus === "executing" || rawStatus === "succeeded" || rawStatus === "failed"
      ? rawStatus
      : parsed.ok === false
        ? "failed"
        : parsed.ok === true
          ? "succeeded"
          : null;
  if (!status) return null;
  return {
    status,
    ...(typeof parsed.ok === "boolean" ? { ok: parsed.ok } : {}),
    ...("output" in parsed ? { output: parsed.output } : {}),
    ...(typeof parsed.error === "string" ? { error: parsed.error } : {}),
    ...(typeof parsed.updatedAt === "string" ? { updatedAt: parsed.updatedAt } : {}),
  };
}

function mapPendingRow(row: PendingRow): PendingItem {
  return {
    id: row.id,
    spaceId: row.space_id,
    topicId: row.topic_id,
    taskId: row.task_id,
    botId: row.bot_id,
    kind: row.kind,
    title: row.title,
    preview: safeParseJson<Record<string, unknown>>(row.preview_json, {}),
    status: row.status,
    executionResult: parsePendingExecutionResult(row.execution_result_json),
    createdAt: row.created_at,
  };
}

function mapMemoryRow(row: MemoryRow): SpaceMemory {
  return {
    id: row.id,
    spaceId: row.space_id,
    topicId: row.topic_id,
    category: row.category,
    title: row.title,
    content: row.content,
    pinned: row.pinned === 1,
    sourceMessageId: row.source_message_id,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function mapScopeRow(row: ScopeRow): SpaceScope {
  const perms = safeParseJson<{ enabled?: boolean }>(row.permissions_json, {});
  const urgent = safeParseJson<{ keywords?: string[]; authors?: string[] }>(
    row.urgent_rules_json,
    {},
  );
  return {
    id: row.id,
    spaceId: row.space_id,
    accountId: row.account_id,
    connectorId: row.connector_id,
    topicId: row.topic_id,
    scopeExternalId: row.scope_external_id,
    scopeName: row.scope_name,
    scopeType: row.scope_type,
    enabled: perms.enabled !== false,
    ...(urgent.keywords?.length ? { urgentKeywords: urgent.keywords } : {}),
    ...(urgent.authors?.length ? { urgentAuthors: urgent.authors } : {}),
  };
}

function mapArtifactRow(row: ArtifactRow): SpaceArtifact {
  return {
    id: row.id,
    spaceId: row.space_id,
    topicId: row.topic_id,
    taskId: row.task_id,
    kind: row.kind,
    title: row.title,
    filePath: row.file_path,
    meta: safeParseJson<Record<string, unknown>>(row.meta_json, {}),
    createdAt: row.created_at,
  };
}

export class SpaceRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(): Space[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, template_id, description, archived_at, created_at
         FROM spaces
         WHERE archived_at IS NULL
         ORDER BY created_at ASC`,
      )
      .all() as unknown as SpaceRow[];
    return rows.map(mapSpaceRow);
  }

  get(spaceId: string): Space | null {
    const row = this.db
      .prepare(
        `SELECT id, name, template_id, description, archived_at, created_at
         FROM spaces
         WHERE id = ?`,
      )
      .get(spaceId) as unknown as SpaceRow | undefined;
    return row ? mapSpaceRow(row) : null;
  }

  create(input: { name: string; templateId?: string; description?: string }): Space {
    const id = randomUUID();
    const now = new Date().toISOString();
    const template =
      (input.templateId ? SPACE_TEMPLATES[input.templateId] : undefined) ??
      SPACE_TEMPLATES["work-default"]!;
    const description = input.description ?? template.description;
    const leadBotId = randomUUID();

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO spaces (id, name, template_id, description, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(id, input.name, input.templateId ?? null, description, now);

      for (const topic of template.topics) {
        this.db
          .prepare(
            `INSERT INTO space_topics (id, space_id, name, color, description, status)
             VALUES (?, ?, ?, ?, ?, 'active')`,
          )
          .run(randomUUID(), id, topic.name, topic.color, topic.description);
      }

      this.db
        .prepare(
          `INSERT INTO bots (id, space_id, role_key, name, is_lead, system_prompt, model_profile, executor_kind, executor_config_json, allowed_tools_json, status)
           VALUES (?, ?, 'lead', 'Lila', 1, ?, 'lead', 'builtin', '{}', '[]', 'idle')`,
        )
        .run(leadBotId, id, DEFAULT_LEAD_SYSTEM_PROMPT);

      for (const extra of template.extraBots ?? []) {
        this.db
          .prepare(
            `INSERT INTO bots (id, space_id, role_key, name, is_lead, system_prompt, model_profile, executor_kind, executor_config_json, allowed_tools_json, status)
             VALUES (?, ?, ?, ?, 0, ?, ?, ?, '{}', '[]', 'idle')`,
          )
          .run(
            randomUUID(),
            id,
            extra.roleKey,
            extra.name,
            extra.systemPrompt,
            extra.modelProfile,
            extra.executorKind,
          );
      }

      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return {
      id,
      name: input.name,
      templateId: input.templateId ?? null,
      description,
      archivedAt: null,
      createdAt: now,
    };
  }

  update(
    spaceId: string,
    patch: { name?: string; description?: string | null },
  ): Space | null {
    const existing = this.get(spaceId);
    if (!existing) return null;

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    const nextDescription =
      patch.description !== undefined ? patch.description : existing.description;

    this.db
      .prepare(
        `UPDATE spaces
         SET name = ?, description = ?
         WHERE id = ?`,
      )
      .run(nextName, nextDescription, spaceId);

    return this.get(spaceId);
  }

  archiveSpace(spaceId: string): boolean {
    const active = this.list();
    if (!active.some((s) => s.id === spaceId)) {
      return false;
    }
    if (active.length <= 1) {
      throw new Error("至少需要保留一个活跃空间，无法归档最后一个空间。");
    }
    const res = this.db
      .prepare("UPDATE spaces SET archived_at = ? WHERE id = ? AND archived_at IS NULL")
      .run(new Date().toISOString(), spaceId);
    return Number(res.changes) > 0;
  }

  listTopics(spaceId: string): SpaceTopic[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, name, color, description, status
         FROM space_topics
         WHERE space_id = ? AND status = 'active'
         ORDER BY rowid ASC`,
      )
      .all(spaceId) as unknown as TopicRow[];
    return rows.map(mapTopicRow);
  }

  upsertTopic(input: {
    spaceId: string;
    id?: string;
    name: string;
    color?: string;
    description?: string | null;
  }): SpaceTopic {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error("主题名称不能为空");
    }

    if (input.id) {
      const existing = this.db
        .prepare(
          `SELECT id, space_id, name, color, description, status
           FROM space_topics
           WHERE id = ? AND space_id = ?`,
        )
        .get(input.id, input.spaceId) as unknown as TopicRow | undefined;
      if (existing) {
        const nextColor = input.color?.trim() || existing.color;
        const nextDesc =
          input.description !== undefined
            ? input.description
            : existing.description;
        this.db
          .prepare(
            `UPDATE space_topics
             SET name = ?, color = ?, description = ?, status = 'active'
             WHERE id = ?`,
          )
          .run(trimmedName, nextColor, nextDesc, existing.id);
        return {
          id: existing.id,
          spaceId: input.spaceId,
          name: trimmedName,
          color: nextColor,
          description: nextDesc,
          status: "active",
        };
      }
    }

    const id = input.id ?? randomUUID();
    const color = input.color?.trim() || "#3b82f6";
    const description = input.description ?? null;
    this.db
      .prepare(
        `INSERT INTO space_topics (id, space_id, name, color, description, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
      )
      .run(id, input.spaceId, trimmedName, color, description);

    return {
      id,
      spaceId: input.spaceId,
      name: trimmedName,
      color,
      description,
      status: "active",
    };
  }

  archiveTopic(spaceId: string, topicId: string): boolean {
    const res = this.db
      .prepare(
        `UPDATE space_topics
         SET status = 'archived'
         WHERE id = ? AND space_id = ?`,
      )
      .run(topicId, spaceId);
    return Number(res.changes) > 0;
  }

  listBots(spaceId: string): Bot[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, role_key, name, is_lead, system_prompt, model_profile, executor_kind, executor_config_json, status
         FROM bots
         WHERE space_id = ?
         ORDER BY is_lead DESC, rowid ASC`,
      )
      .all(spaceId) as unknown as BotRow[];
    return rows.map(mapBotRow);
  }

  ensureLeadBot(spaceId: string): Bot {
    const existing = this.db
      .prepare(
        `SELECT id, space_id, role_key, name, is_lead, system_prompt, model_profile, executor_kind, executor_config_json, status
         FROM bots
         WHERE space_id = ? AND is_lead = 1
         LIMIT 1`,
      )
      .get(spaceId) as unknown as BotRow | undefined;

    if (existing) {
      return mapBotRow(existing);
    }

    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO bots (id, space_id, role_key, name, is_lead, system_prompt, model_profile, executor_kind, executor_config_json, allowed_tools_json, status)
         VALUES (?, ?, 'lead', 'Lila', 1, ?, 'lead', 'builtin', '{}', '[]', 'idle')`,
      )
      .run(id, spaceId, DEFAULT_LEAD_SYSTEM_PROMPT);

    return {
      id,
      spaceId,
      roleKey: "lead",
      name: "Lila",
      isLead: true,
      systemPrompt: DEFAULT_LEAD_SYSTEM_PROMPT,
      modelProfile: "lead",
      executorKind: "builtin",
      executorConfig: null,
      status: "idle",
    };
  }

  setBotStatus(botId: string, status: BotStatus): void {
    this.db.prepare("UPDATE bots SET status = ? WHERE id = ?").run(status, botId);
  }

  getBot(botId: string): Bot | null {
    const row = this.db
      .prepare(
        `SELECT id, space_id, role_key, name, is_lead, system_prompt, model_profile, executor_kind, executor_config_json, status
         FROM bots
         WHERE id = ?`,
      )
      .get(botId) as unknown as BotRow | undefined;
    return row ? mapBotRow(row) : null;
  }

  upsertBot(input: {
    spaceId: string;
    id?: string;
    roleKey: string;
    name: string;
    systemPrompt?: string;
    modelProfile?: ModelProfileKey;
    executorKind?: BotExecutorKind;
    executorConfig?: BotExecutorConfig | null;
  }): Bot {
    const name = input.name.trim();
    const roleKey = input.roleKey.trim();
    if (!name || !roleKey) {
      throw new Error("成员名称与角色标识不能为空");
    }

    if (input.id) {
      const existing = this.getBot(input.id);
      if (existing && existing.spaceId === input.spaceId) {
        const nextExecutorKind: BotExecutorKind = existing.isLead
          ? "builtin"
          : (input.executorKind ?? existing.executorKind);
        const nextModelProfile = input.modelProfile ?? existing.modelProfile;
        const nextPrompt =
          input.systemPrompt !== undefined
            ? input.systemPrompt
            : existing.systemPrompt;
        const nextConfig =
          input.executorConfig !== undefined
            ? input.executorConfig
            : existing.executorConfig;

        this.db
          .prepare(
            `UPDATE bots
             SET role_key = ?, name = ?, system_prompt = ?, model_profile = ?, executor_kind = ?, executor_config_json = ?
             WHERE id = ?`,
          )
          .run(
            existing.isLead ? "lead" : roleKey,
            name,
            nextPrompt,
            nextModelProfile,
            nextExecutorKind,
            JSON.stringify(nextConfig ?? {}),
            existing.id,
          );
        return this.getBot(existing.id)!;
      }
    }

    const id = input.id ?? randomUUID();
    const executorKind: BotExecutorKind =
      input.executorKind ?? (roleKey === "engineer" ? "pi_coding" : "builtin");
    const modelProfile: ModelProfileKey =
      input.modelProfile ??
      (roleKey === "engineer" ? "worker_coding" : "worker_reasoning");
    const systemPrompt =
      input.systemPrompt?.trim() ||
      (roleKey === "engineer"
        ? "你是空间内的工程师 Bot，负责在绑定的本地代码目录中排查问题、修改代码并验证测试。"
        : `你是空间内的${name}，负责在隔离任务上下文中高效完成总管派发的异步任务。`);

    this.db
      .prepare(
        `INSERT INTO bots (id, space_id, role_key, name, is_lead, system_prompt, model_profile, executor_kind, executor_config_json, allowed_tools_json, status)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, '[]', 'idle')`,
      )
      .run(
        id,
        input.spaceId,
        roleKey,
        name,
        systemPrompt,
        modelProfile,
        executorKind,
        JSON.stringify(input.executorConfig ?? {}),
      );

    return this.getBot(id)!;
  }

  deleteBot(spaceId: string, botId: string): boolean {
    const bot = this.getBot(botId);
    if (!bot || bot.spaceId !== spaceId) return false;
    if (bot.isLead) {
      throw new Error("不能移出空间默认总管 Bot");
    }
    const res = this.db
      .prepare("DELETE FROM bots WHERE id = ? AND space_id = ? AND is_lead = 0")
      .run(botId, spaceId);
    return Number(res.changes) > 0;
  }

  private ensureLocalWorkspaceAccount(): string {
    const accountId = "local-workspace-default";
    const existing = this.db
      .prepare("SELECT id FROM connector_accounts WHERE id = ?")
      .get(accountId) as unknown as { id: string } | undefined;
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO connector_accounts (id, connector_id, display_name, auth_state, secret_ref, meta_json, updated_at)
           VALUES (?, 'local-workspace', '本机文件系统', 'connected', 'none', '{}', ?)`,
        )
        .run(accountId, new Date().toISOString());
    }
    return accountId;
  }

  listScopes(spaceId: string): SpaceScope[] {
    const rows = this.db
      .prepare(
        `SELECT s.id, s.space_id, s.account_id, a.connector_id, s.topic_id, s.scope_external_id, s.scope_name, s.scope_type, s.permissions_json, s.urgent_rules_json
         FROM space_scopes s
         JOIN connector_accounts a ON a.id = s.account_id
         WHERE s.space_id = ?
         ORDER BY s.rowid ASC`,
      )
      .all(spaceId) as unknown as ScopeRow[];
    return rows.map(mapScopeRow);
  }

  listEnabledWorkspaceDirs(spaceId: string, topicId?: string | null): string[] {
    const scopes = this.listScopes(spaceId).filter(
      (s) => s.connectorId === "local-workspace" && s.enabled,
    );
    if (topicId) {
      const topicMatched = scopes.filter((s) => s.topicId === topicId);
      if (topicMatched.length > 0) {
        return topicMatched.map((s) => s.scopeExternalId);
      }
    }
    return scopes.map((s) => s.scopeExternalId);
  }

  bindLocalWorkspaceScope(input: {
    spaceId: string;
    directoryPath: string;
    name?: string;
    topicId?: string | null;
  }): SpaceScope {
    const absPath = resolvePath(input.directoryPath.trim());
    if (!existsSync(absPath) || !statSync(absPath).isDirectory()) {
      throw new Error(`本地目录不存在或不可访问：${absPath}`);
    }
    const accountId = this.ensureLocalWorkspaceAccount();
    const existing = this.db
      .prepare(
        `SELECT id FROM space_scopes
         WHERE space_id = ? AND account_id = ? AND scope_external_id = ?`,
      )
      .get(input.spaceId, accountId, absPath) as unknown as { id: string } | undefined;

    const scopeName = input.name?.trim() || basename(absPath) || absPath;
    if (existing) {
      this.db
        .prepare(
          `UPDATE space_scopes
           SET scope_name = ?, topic_id = ?, permissions_json = ?
           WHERE id = ?`,
        )
        .run(
          scopeName,
          input.topicId ?? null,
          JSON.stringify({ enabled: true, mode: "workspace-write" }),
          existing.id,
        );
      return this.listScopes(input.spaceId).find((s) => s.id === existing.id)!;
    }

    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO space_scopes (id, space_id, account_id, topic_id, scope_external_id, scope_name, scope_type, permissions_json, urgent_rules_json)
         VALUES (?, ?, ?, ?, ?, ?, 'directory', ?, '{}')`,
      )
      .run(
        id,
        input.spaceId,
        accountId,
        input.topicId ?? null,
        absPath,
        scopeName,
        JSON.stringify({ enabled: true, mode: "workspace-write" }),
      );

    return this.listScopes(input.spaceId).find((s) => s.id === id)!;
  }

  toggleScope(spaceId: string, scopeId: string, enabled: boolean): SpaceScope | null {
    const existing = this.db
      .prepare(
        "SELECT permissions_json FROM space_scopes WHERE id = ? AND space_id = ?",
      )
      .get(scopeId, spaceId) as unknown as { permissions_json: string } | undefined;
    if (!existing) return null;

    const perms = safeParseJson<Record<string, unknown>>(existing.permissions_json, {});
    perms.enabled = enabled;
    this.db
      .prepare("UPDATE space_scopes SET permissions_json = ? WHERE id = ?")
      .run(JSON.stringify(perms), scopeId);

    return this.listScopes(spaceId).find((s) => s.id === scopeId) ?? null;
  }

  updateScope(
    spaceId: string,
    scopeId: string,
    patch: {
      topicId?: string | null;
      urgentKeywords?: string[];
      urgentAuthors?: string[];
    },
  ): SpaceScope | null {
    const existing = this.db
      .prepare(
        "SELECT topic_id, urgent_rules_json FROM space_scopes WHERE id = ? AND space_id = ?",
      )
      .get(scopeId, spaceId) as unknown as
      | { topic_id: string | null; urgent_rules_json: string }
      | undefined;
    if (!existing) return null;

    const nextTopicId =
      patch.topicId !== undefined ? patch.topicId : existing.topic_id;
    const prevRules = safeParseJson<{ keywords?: string[]; authors?: string[] }>(
      existing.urgent_rules_json,
      {},
    );
    const nextRules = {
      ...(patch.urgentKeywords !== undefined
        ? { keywords: patch.urgentKeywords.map((s) => s.trim()).filter(Boolean) }
        : prevRules.keywords
          ? { keywords: prevRules.keywords }
          : {}),
      ...(patch.urgentAuthors !== undefined
        ? { authors: patch.urgentAuthors.map((s) => s.trim()).filter(Boolean) }
        : prevRules.authors
          ? { authors: prevRules.authors }
          : {}),
    };

    this.db
      .prepare(
        "UPDATE space_scopes SET topic_id = ?, urgent_rules_json = ? WHERE id = ? AND space_id = ?",
      )
      .run(nextTopicId, JSON.stringify(nextRules), scopeId, spaceId);

    return this.listScopes(spaceId).find((s) => s.id === scopeId) ?? null;
  }

  removeScope(spaceId: string, scopeId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM space_scopes WHERE id = ? AND space_id = ?")
      .run(scopeId, spaceId);
    return Number(res.changes) > 0;
  }

  createArtifact(input: {
    spaceId: string;
    topicId?: string | null;
    taskId?: string | null;
    kind: "markdown" | "git_diff" | "file";
    title: string;
    filePath: string;
    meta?: Record<string, unknown>;
  }): SpaceArtifact {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO artifacts (id, space_id, topic_id, task_id, kind, title, file_path, meta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.spaceId,
        input.topicId ?? null,
        input.taskId ?? null,
        input.kind,
        input.title,
        input.filePath,
        JSON.stringify(input.meta ?? {}),
        now,
      );

    return {
      id,
      spaceId: input.spaceId,
      topicId: input.topicId ?? null,
      taskId: input.taskId ?? null,
      kind: input.kind,
      title: input.title,
      filePath: input.filePath,
      meta: input.meta ?? {},
      createdAt: now,
    };
  }

  listArtifacts(spaceId: string, limit = 30): SpaceArtifact[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, task_id, kind, title, file_path, meta_json, created_at
         FROM artifacts
         WHERE space_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(spaceId, limit) as unknown as ArtifactRow[];
    return rows.map(mapArtifactRow);
  }

  listArtifactsByTask(taskId: string): SpaceArtifact[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, task_id, kind, title, file_path, meta_json, created_at
         FROM artifacts
         WHERE task_id = ?
         ORDER BY created_at DESC`,
      )
      .all(taskId) as unknown as ArtifactRow[];
    return rows.map(mapArtifactRow);
  }

  listMemories(spaceId: string): SpaceMemory[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, category, title, content, pinned, source_message_id, updated_by, updated_at
         FROM memories
         WHERE space_id = ?
         ORDER BY pinned DESC, updated_at DESC`,
      )
      .all(spaceId) as unknown as MemoryRow[];
    return rows.map(mapMemoryRow);
  }

  upsertMemory(input: {
    spaceId: string;
    id?: string;
    topicId?: string | null;
    category: MemoryCategory;
    title: string;
    content: string;
    pinned?: boolean;
    sourceMessageId?: string | null;
    updatedBy?: "ai" | "user";
  }): SpaceMemory {
    const now = new Date().toISOString();
    const title = input.title.trim();
    const content = input.content.trim();
    const updatedBy = input.updatedBy ?? "user";
    if (!title || !content) {
      throw new Error("记忆标题与内容不能为空");
    }

    // Check explicit id first
    let existing: MemoryRow | undefined;
    if (input.id) {
      existing = this.db
        .prepare(
          `SELECT id, space_id, topic_id, category, title, content, pinned, source_message_id, updated_by, updated_at
           FROM memories
           WHERE id = ? AND space_id = ?`,
        )
        .get(input.id, input.spaceId) as unknown as MemoryRow | undefined;
    }

    // For AI-extracted memories without explicit ID, deduplicate by title within space
    if (!existing && updatedBy === "ai") {
      existing = this.db
        .prepare(
          `SELECT id, space_id, topic_id, category, title, content, pinned, source_message_id, updated_by, updated_at
           FROM memories
           WHERE space_id = ? AND LOWER(title) = LOWER(?)
           LIMIT 1`,
        )
        .get(input.spaceId, title) as unknown as MemoryRow | undefined;

      // Respect user-pinned manual corrections: AI should not overwrite them
      if (existing && existing.updated_by === "user" && existing.pinned === 1) {
        return mapMemoryRow(existing);
      }
    }

    if (existing) {
      const nextTopicId =
        input.topicId !== undefined ? input.topicId : existing.topic_id;
      const nextPinned =
        input.pinned !== undefined ? (input.pinned ? 1 : 0) : existing.pinned;
      const nextSourceId =
        input.sourceMessageId !== undefined
          ? input.sourceMessageId
          : existing.source_message_id;

      this.db
        .prepare(
          `UPDATE memories
           SET topic_id = ?, category = ?, title = ?, content = ?, pinned = ?, source_message_id = ?, updated_by = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          nextTopicId,
          input.category,
          title,
          content,
          nextPinned,
          nextSourceId,
          updatedBy,
          now,
          existing.id,
        );

      return {
        id: existing.id,
        spaceId: input.spaceId,
        topicId: nextTopicId,
        category: input.category,
        title,
        content,
        pinned: nextPinned === 1,
        sourceMessageId: nextSourceId,
        updatedBy,
        updatedAt: now,
      };
    }

    const id = input.id ?? randomUUID();
    const pinned = input.pinned ? 1 : 0;
    this.db
      .prepare(
        `INSERT INTO memories (id, space_id, topic_id, category, title, content, pinned, source_message_id, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.spaceId,
        input.topicId ?? null,
        input.category,
        title,
        content,
        pinned,
        input.sourceMessageId ?? null,
        updatedBy,
        now,
      );

    return {
      id,
      spaceId: input.spaceId,
      topicId: input.topicId ?? null,
      category: input.category,
      title,
      content,
      pinned: pinned === 1,
      sourceMessageId: input.sourceMessageId ?? null,
      updatedBy,
      updatedAt: now,
    };
  }

  deleteMemory(spaceId: string, memoryId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM memories WHERE id = ? AND space_id = ?")
      .run(memoryId, spaceId);
    return Number(res.changes) > 0;
  }

  searchMemories(spaceId: string, query: string, limit = 15): SpaceMemory[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const likePattern = `%${trimmed}%`;
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, category, title, content, pinned, source_message_id, updated_by, updated_at
         FROM memories
         WHERE space_id = ? AND (title LIKE ? OR content LIKE ?)
         ORDER BY pinned DESC, updated_at DESC
         LIMIT ?`,
      )
      .all(spaceId, likePattern, likePattern, limit) as unknown as MemoryRow[];
    return rows.map(mapMemoryRow);
  }

  appendMessage(input: {
    spaceId: string;
    topicId?: string | null;
    senderType: MessageSenderType;
    senderBotId?: string | null;
    kind?: MessageKind;
    content: string;
    attachments?: MessageAttachment[];
    meta?: Record<string, unknown> | null;
  }): SpaceMessage {
    const id = randomUUID();
    const now = new Date().toISOString();
    const kind = input.kind ?? "chat";
    const attachments =
      input.attachments && input.attachments.length > 0 ? input.attachments : undefined;
    const mergedMeta: Record<string, unknown> | null = attachments
      ? { ...input.meta, attachments }
      : (input.meta ?? null);
    const metaJson = mergedMeta ? JSON.stringify(mergedMeta) : null;

    const ftsParts: string[] = [];
    if (input.content.trim().length > 0) {
      ftsParts.push(input.content);
    }
    if (attachments) {
      ftsParts.push(attachments.map((att) => att.name).join(" "));
    }
    const ftsText = ftsParts.join("\n").trim();

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO messages (id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.spaceId,
          input.topicId ?? null,
          input.senderType,
          input.senderBotId ?? null,
          kind,
          input.content,
          metaJson,
          now,
        );

      if (ftsText.length > 0) {
        this.db
          .prepare(
            `INSERT INTO messages_fts (message_id, space_id, content)
             VALUES (?, ?, ?)`,
          )
          .run(id, input.spaceId, normalizeForFts(ftsText));
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return {
      id,
      spaceId: input.spaceId,
      topicId: input.topicId ?? null,
      senderType: input.senderType,
      senderBotId: input.senderBotId ?? null,
      kind,
      content: input.content,
      ...(attachments ? { attachments } : {}),
      meta: mergedMeta,
      archivedInSummaryId: null,
      createdAt: now,
    };
  }

  updateMessageContent(
    messageId: string,
    content: string,
    meta?: Record<string, unknown> | null,
  ): SpaceMessage | null {
    const existing = this.db
      .prepare(
        `SELECT id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, archived_in_summary_id, created_at
         FROM messages
         WHERE id = ?`,
      )
      .get(messageId) as unknown as MessageRow | undefined;
    if (!existing) return null;

    const nextMetaJson =
      meta !== undefined
        ? meta === null
          ? null
          : JSON.stringify(meta)
        : existing.meta_json;

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `UPDATE messages
           SET content = ?, meta_json = ?
           WHERE id = ?`,
        )
        .run(content, nextMetaJson, messageId);

      this.db
        .prepare("DELETE FROM messages_fts WHERE message_id = ?")
        .run(messageId);
      if (content.trim().length > 0) {
        this.db
          .prepare(
            `INSERT INTO messages_fts (message_id, space_id, content)
             VALUES (?, ?, ?)`,
          )
          .run(messageId, existing.space_id, normalizeForFts(content));
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    const updated = this.db
      .prepare(
        `SELECT id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, archived_in_summary_id, created_at
         FROM messages
         WHERE id = ?`,
      )
      .get(messageId) as unknown as MessageRow;
    return mapMessageRow(updated);
  }

  getMessage(messageId: string): SpaceMessage | null {
    const row = this.db
      .prepare(
        `SELECT id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, archived_in_summary_id, created_at
         FROM messages
         WHERE id = ?`,
      )
      .get(messageId) as unknown as MessageRow | undefined;
    return row ? mapMessageRow(row) : null;
  }

  getMessageWithContext(
    spaceId: string,
    messageId: string,
    contextCount = 2,
  ): { message: SpaceMessage; before: SpaceMessage[]; after: SpaceMessage[] } | null {
    const target = this.db
      .prepare(
        `SELECT rowid, id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, archived_in_summary_id, created_at
         FROM messages
         WHERE id = ? AND space_id = ?`,
      )
      .get(messageId, spaceId) as unknown as (MessageRow & { rowid: number }) | undefined;
    if (!target) return null;

    const safeCount = Math.max(0, Math.min(10, Math.floor(contextCount)));
    const beforeRows =
      safeCount > 0
        ? (this.db
            .prepare(
              `SELECT id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, archived_in_summary_id, created_at
               FROM messages
               WHERE space_id = ? AND rowid < ?
               ORDER BY rowid DESC
               LIMIT ?`,
            )
            .all(spaceId, target.rowid, safeCount) as unknown as MessageRow[])
        : [];

    const afterRows =
      safeCount > 0
        ? (this.db
            .prepare(
              `SELECT id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, archived_in_summary_id, created_at
               FROM messages
               WHERE space_id = ? AND rowid > ?
               ORDER BY rowid ASC
               LIMIT ?`,
            )
            .all(spaceId, target.rowid, safeCount) as unknown as MessageRow[])
        : [];

    return {
      message: mapMessageRow(target),
      before: beforeRows.reverse().map(mapMessageRow),
      after: afterRows.map(mapMessageRow),
    };
  }

  updateMessageTopic(
    spaceId: string,
    messageId: string,
    topicId: string | null,
  ): SpaceMessage | null {
    const existing = this.getMessage(messageId);
    if (!existing || existing.spaceId !== spaceId) return null;
    this.db
      .prepare("UPDATE messages SET topic_id = ? WHERE id = ? AND space_id = ?")
      .run(topicId, messageId, spaceId);
    return this.getMessage(messageId);
  }

  listRecentMessages(spaceId: string, limit = 40): SpaceMessage[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, archived_in_summary_id, created_at
         FROM messages
         WHERE space_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?`,
      )
      .all(spaceId, limit) as unknown as MessageRow[];
    return rows.reverse().map(mapMessageRow);
  }

  listUnarchivedMessages(spaceId: string): SpaceMessage[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, sender_type, sender_bot_id, kind, content, meta_json, archived_in_summary_id, created_at
         FROM messages
         WHERE space_id = ? AND archived_in_summary_id IS NULL
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(spaceId) as unknown as MessageRow[];
    return rows.map(mapMessageRow);
  }

  listSummaries(spaceId: string, limit = 20): MessageSummary[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_ids_json, first_message_id, last_message_id, summary_text, key_decisions_json, related_task_ids_json, created_at
         FROM message_summaries
         WHERE space_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT ?`,
      )
      .all(spaceId, limit) as unknown as SummaryRow[];
    return rows.reverse().map(mapSummaryRow);
  }

  createSummaryAndArchiveMessages(input: {
    spaceId: string;
    topicIds: string[];
    firstMessageId: string;
    lastMessageId: string;
    messageIds: string[];
    summaryText: string;
    keyDecisions: string[];
    relatedTaskIds?: string[];
  }): MessageSummary {
    const id = randomUUID();
    const now = new Date().toISOString();
    const relatedTaskIds = input.relatedTaskIds ?? [];

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO message_summaries (id, space_id, topic_ids_json, first_message_id, last_message_id, summary_text, key_decisions_json, related_task_ids_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.spaceId,
          JSON.stringify(input.topicIds),
          input.firstMessageId,
          input.lastMessageId,
          input.summaryText,
          JSON.stringify(input.keyDecisions),
          JSON.stringify(relatedTaskIds),
          now,
        );

      const updateStmt = this.db.prepare(
        `UPDATE messages
         SET archived_in_summary_id = ?
         WHERE id = ? AND space_id = ? AND archived_in_summary_id IS NULL`,
      );
      for (const msgId of input.messageIds) {
        updateStmt.run(id, msgId, input.spaceId);
      }

      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return {
      id,
      spaceId: input.spaceId,
      topicIds: input.topicIds,
      firstMessageId: input.firstMessageId,
      lastMessageId: input.lastMessageId,
      summaryText: input.summaryText,
      keyDecisions: input.keyDecisions,
      relatedTaskIds,
      createdAt: now,
    };
  }

  listActiveAndRecentTasks(spaceId: string): Task[] {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, bot_id, title, external_session_id, status, progress_text, result_summary, error_text, created_at, finished_at
         FROM tasks
         WHERE space_id = ? AND (status IN ('queued', 'running', 'waiting_user') OR finished_at >= ?)
         ORDER BY created_at DESC
         LIMIT 20`,
      )
      .all(spaceId, cutoff) as unknown as TaskRow[];
    return rows.map(mapTaskRow);
  }

  listOpenPendingItems(spaceId: string, limit = 15): PendingItem[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, task_id, bot_id, kind, title, preview_json, status, created_at
         FROM pending_items
         WHERE space_id = ? AND status = 'pending'
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(spaceId, limit) as unknown as PendingRow[];
    return rows.map(mapPendingRow);
  }

  listRecentPendingItems(spaceId: string, limit = 50): PendingItem[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, task_id, bot_id, kind, title, preview_json, status, created_at
         FROM pending_items
         WHERE space_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(spaceId, limit) as unknown as PendingRow[];
    return rows.map(mapPendingRow);
  }

  searchMessages(spaceId: string, query: string, limit = 20): SpaceMessage[] {
    const matchExpr = buildFtsQuery(query);
    if (!matchExpr) return [];
    const rows = this.db
      .prepare(
        `SELECT m.id, m.space_id, m.topic_id, m.sender_type, m.sender_bot_id, m.kind, m.content, m.meta_json, m.archived_in_summary_id, m.created_at
         FROM messages_fts f
         JOIN messages m ON m.id = f.message_id
         WHERE f.space_id = ? AND messages_fts MATCH ?
         ORDER BY bm25(messages_fts)
         LIMIT ?`,
      )
      .all(spaceId, matchExpr, limit) as unknown as MessageRow[];
    return rows.map(mapMessageRow);
  }

  openSnapshot(spaceId: string): SpaceSnapshot | null {
    const space = this.get(spaceId);
    if (!space) {
      return null;
    }

    this.ensureLeadBot(spaceId);

    const topics = this.listTopics(spaceId);
    const bots = this.listBots(spaceId);
    const scopes = this.listScopes(spaceId);
    const messages = this.listRecentMessages(spaceId, 200);
    const summaries = this.listSummaries(spaceId, 30);
    const artifacts = this.listArtifacts(spaceId, 30);

    const tasks = (
      this.db
        .prepare(
          `SELECT id, space_id, topic_id, bot_id, title, external_session_id, status, progress_text, result_summary, error_text, created_at, finished_at
           FROM tasks
           WHERE space_id = ?
           ORDER BY created_at DESC
           LIMIT 50`,
        )
        .all(spaceId) as unknown as TaskRow[]
    ).map(mapTaskRow);

    // Always return ALL unresolved pending items so older approvals can never be crowded out,
    // plus the most recent 50 resolved records for history display.
    const unresolvedPending = (
      this.db
        .prepare(
          `SELECT id, space_id, topic_id, task_id, bot_id, kind, title, preview_json, status, execution_result_json, created_at
           FROM pending_items
           WHERE space_id = ? AND status = 'pending'
           ORDER BY created_at DESC`,
        )
        .all(spaceId) as unknown as PendingRow[]
    ).map(mapPendingRow);

    const recentResolvedPending = (
      this.db
        .prepare(
          `SELECT id, space_id, topic_id, task_id, bot_id, kind, title, preview_json, status, execution_result_json, created_at
           FROM pending_items
           WHERE space_id = ? AND status != 'pending'
           ORDER BY created_at DESC
           LIMIT 50`,
        )
        .all(spaceId) as unknown as PendingRow[]
    ).map(mapPendingRow);

    const pendingItems = [...unresolvedPending, ...recentResolvedPending];

    const memories = this.listMemories(spaceId);

    const eventRows = this.db
      .prepare(
        `SELECT id, account_id, space_id, scope_id, topic_id, connector_id, external_id, event_type, author, title, body, raw_url, occurred_at, ingested_at, is_urgent, digested_at
         FROM external_events
         WHERE space_id = ?
         ORDER BY occurred_at DESC
         LIMIT 80`,
      )
      .all(spaceId) as unknown as Array<{
      id: string;
      account_id: string;
      space_id: string;
      scope_id: string;
      topic_id: string | null;
      connector_id: string;
      external_id: string;
      event_type: string;
      author: string;
      title: string | null;
      body: string;
      raw_url: string | null;
      occurred_at: string;
      ingested_at: string;
      is_urgent: number;
      digested_at: string | null;
    }>;

    const events: ExternalEventRecord[] = eventRows.map((row) => ({
      id: row.id,
      accountId: row.account_id,
      spaceId: row.space_id,
      scopeId: row.scope_id,
      topicId: row.topic_id,
      connectorId: row.connector_id,
      externalId: row.external_id,
      eventType: row.event_type,
      author: row.author,
      title: row.title,
      body: row.body,
      rawUrl: row.raw_url,
      occurredAt: row.occurred_at,
      ingestedAt: row.ingested_at,
      isUrgent: row.is_urgent === 1,
      digestedAt: row.digested_at,
    }));

    const scheduleRows = this.db
      .prepare(
        `SELECT id, space_id, name, cron_expr, timezone, kind, prompt_template, enabled, last_run_at, next_run_at
         FROM schedules
         WHERE space_id = ?
         ORDER BY rowid ASC`,
      )
      .all(spaceId) as unknown as Array<{
      id: string;
      space_id: string;
      name: string;
      cron_expr: string;
      timezone: string;
      kind: "digest" | "custom_prompt";
      prompt_template: string;
      enabled: number;
      last_run_at: string | null;
      next_run_at: string | null;
    }>;

    const schedules: SpaceScheduleRecord[] = scheduleRows.map((row) => ({
      id: row.id,
      spaceId: row.space_id,
      name: row.name,
      cronExpr: row.cron_expr,
      timezone: row.timezone,
      kind: row.kind,
      promptTemplate: row.prompt_template,
      enabled: row.enabled === 1,
      lastRunAt: row.last_run_at,
      nextRunAt: row.next_run_at,
    }));

    return {
      space,
      topics,
      bots,
      scopes,
      messages,
      summaries,
      tasks,
      pendingItems,
      memories,
      artifacts,
      events,
      schedules,
    };
  }
}
