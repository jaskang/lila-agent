import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ConnectorDefinition,
  NormalizedExternalEvent,
  ScopeDescriptor,
} from "@lila/protocol";
import { z } from "zod";
import { defineConnectorAction } from "./action-helper.js";

export interface WhatsAppRecentMessagesResult {
  events: NormalizedExternalEvent[];
  anchors: Record<
    string,
    {
      hasAnchor: boolean;
      cachedCount: number;
      oldestTimestampMs: number | null;
    }
  >;
}

export interface WhatsAppFetchOlderResult {
  requested: boolean;
  received: boolean;
  addedCount?: number;
  events: NormalizedExternalEvent[];
  note?: string;
}

export interface WhatsAppRuntimeBridge {
  listChats(accountId: string): Promise<ScopeDescriptor[]>;
  getRecentMessages(
    accountId: string,
    params: { jids: string[]; limit?: number },
  ): Promise<WhatsAppRecentMessagesResult>;
  listStoredMessages?(
    spaceId: string,
    params: { jids: string[]; limit?: number },
  ): Promise<NormalizedExternalEvent[]>;
  fetchOlderHistory(
    accountId: string,
    params: {
      spaceId: string;
      jid: string;
      count?: number;
    },
  ): Promise<WhatsAppFetchOlderResult>;
  sendMessage(
    accountId: string,
    params: { jid: string; text: string },
  ): Promise<{ jid: string; messageId: string | null }>;
  resolveCanonicalJid?(accountId: string, jid: string): string;
}

let runtimeBridge: WhatsAppRuntimeBridge | null = null;

export function registerWhatsAppRuntimeBridge(
  bridge: WhatsAppRuntimeBridge | null,
): void {
  runtimeBridge = bridge;
}

export function getWhatsAppWorkerEntryPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "../workers/whatsapp-worker.js");
}

function resolveTargetDisplay(
  jid: string,
  boundScopes: Array<{ externalId: string; name: string }>,
): string {
  const matched = boundScopes.find((s) => s.externalId === jid);
  return matched ? `${matched.name} (${jid})` : jid;
}

export const whatsappConnector: ConnectorDefinition = {
  id: "whatsapp",
  displayName: "WhatsApp（个人号）",
  description:
    "基于 Baileys 独立隔离长连接扫码接入，支持绑定会话的近期历史同步、按需向前翻页、实时静默入库、高优提醒，外发 100% 人工预览确认。",
  authMode: "qr_code",
  ingestMode: "stream",
  isolatedWorker: true,
  promptHint:
    "个人 WhatsApp 仅可读取与发送当前空间已绑定 Scope 内的联系人或群聊消息：查消息可调用 whatsapp_list_recent_messages（或 query_events），需要更早记录可调用 whatsapp_fetch_older_history；严禁批量群发；发信时直接调用 whatsapp_send_message({ jid, text }) 由系统弹出可编辑的确认卡片，不要先让用户打字回复“确认”，也不要不调工具直接文字假装已出卡片。",

  auth: {
    async startAuth() {
      throw new Error("请通过扫码连接向导（whatsapp.connect）完成 WhatsApp 绑定。");
    },
    async testConnection() {
      return { ok: true, displayName: "WhatsApp（独立子进程长连接）" };
    },
  },

  async listScopes(secret): Promise<ScopeDescriptor[]> {
    const accountId = secret.accountId?.trim();
    if (!accountId || !runtimeBridge) {
      return [];
    }
    return runtimeBridge.listChats(accountId);
  },

  ingest: {
    async poll({ secret, scopes }) {
      const accountId = secret.accountId?.trim();
      const hasAllScope = scopes.some(
        (s) => s.externalId === "*" || s.scopeType === "all",
      );
      const jids = hasAllScope
        ? ["*"]
        : scopes.map((s) => s.externalId).filter(Boolean);
      if (!accountId || !runtimeBridge || jids.length === 0) {
        return { events: [], nextCursors: {} };
      }

      const recent = await runtimeBridge
        .getRecentMessages(accountId, { jids, limit: 200 })
        .catch(() => ({ events: [], anchors: {} }));

      return {
        events: recent.events.map((ev) => ({
          ...ev,
          meta: { ...ev.meta, isHistory: true },
        })),
        nextCursors: {},
      };
    },
  },

  actions: [
    defineConnectorAction({
      name: "list_recent_messages",
      description:
        "读取当前空间已绑定的 WhatsApp 群聊或联系人的近期历史与实时消息（只读，不越权访问未绑定私聊）",
      riskLevel: "read",
      inputSchema: z.object({
        jid: z
          .string()
          .optional()
          .describe("可选，指定单个已绑定群聊/联系人 JID；不填则返回当前空间全部已绑定会话的近期消息"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("返回条数上限，默认 30"),
      }),
      async execute(input, ctx) {
        const boundJids = ctx.boundScopes.map((s) => s.externalId);
        let targetJids = boundJids;

        if (input.jid?.trim()) {
          const rawJid = input.jid.trim();
          const requestedJid =
            runtimeBridge?.resolveCanonicalJid?.(ctx.accountId, rawJid) ?? rawJid;
          if (!boundJids.includes(requestedJid)) {
            throw new Error(
              `目标 ${rawJid} 未绑定到当前空间范围，已拦截越界读取。`,
            );
          }
          targetJids = [requestedJid];
        }

        const limit = input.limit ?? 30;
        const merged = new Map<string, NormalizedExternalEvent>();

        if (runtimeBridge?.listStoredMessages) {
          const stored = await runtimeBridge.listStoredMessages(ctx.spaceId, {
            jids: targetJids,
            limit,
          });
          for (const ev of stored) {
            merged.set(ev.externalId, ev);
          }
        }

        let anchors: WhatsAppRecentMessagesResult["anchors"] = {};
        if (runtimeBridge) {
          const live = await runtimeBridge
            .getRecentMessages(ctx.accountId, { jids: targetJids, limit })
            .catch(() => ({ events: [], anchors: {} }));
          anchors = live.anchors;
          for (const ev of live.events) {
            merged.set(ev.externalId, ev);
          }
        }

        const sorted = Array.from(merged.values())
          .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
          .slice(-limit);

        return {
          total: sorted.length,
          scopes: ctx.boundScopes
            .filter((s) => targetJids.includes(s.externalId))
            .map((s) => ({
              jid: s.externalId,
              name: s.name,
              hasAnchor:
                anchors[s.externalId]?.hasAnchor ||
                sorted.some((ev) => ev.scopeExternalId === s.externalId),
            })),
          messages: sorted.map((ev) => ({
            jid: ev.scopeExternalId,
            author: ev.author,
            body: ev.body,
            occurredAt: ev.occurredAt,
            fromMe: Boolean(ev.meta?.fromMe),
          })),
          ...(sorted.length === 0
            ? {
                note: "当前已绑定会话暂未采集到历史消息。WhatsApp 采用端到端加密，仅在扫码关联设备时由手机主动推送近期历史记录；若是在开启历史同步前绑定的账号，可在「应用设置 → 连接账号」中点击 WhatsApp 扫码重连触发手机同步历史记录。",
              }
            : {}),
        };
      },
    }),

    defineConnectorAction({
      name: "fetch_older_history",
      description:
        "针对已绑定的某个 WhatsApp 群聊或联系人，向手机端按需请求更早的历史聊天记录（需要该会话已有至少 1 条消息作为锚点）",
      riskLevel: "read",
      inputSchema: z.object({
        jid: z.string().min(3).describe("目标已绑定 WhatsApp JID"),
        count: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("向前拉取条数，默认 30"),
      }),
      async execute(input, ctx) {
        if (!runtimeBridge) {
          throw new Error("WhatsApp 独立长连接子进程未运行，请先重新连接。");
        }
        const rawJid = input.jid.trim();
        const jid =
          runtimeBridge.resolveCanonicalJid?.(ctx.accountId, rawJid) ?? rawJid;
        const allowed = ctx.boundScopes.some((s) => s.externalId === jid);
        if (!allowed) {
          throw new Error(
            `目标 ${rawJid} 未绑定到当前空间范围，已拦截越界拉取。`,
          );
        }

        const res = await runtimeBridge.fetchOlderHistory(ctx.accountId, {
          spaceId: ctx.spaceId,
          jid,
          count: input.count ?? 30,
        });

        return {
          jid,
          requested: res.requested,
          received: res.received,
          addedCount: res.addedCount ?? 0,
          messageCount: res.events.length,
          messages: res.events.slice(-30).map((ev) => ({
            author: ev.author,
            body: ev.body,
            occurredAt: ev.occurredAt,
            fromMe: Boolean(ev.meta?.fromMe),
          })),
          ...(res.note ? { note: res.note } : {}),
        };
      },
    }),

    defineConnectorAction({
      name: "send_message",
      description:
        "向当前空间已绑定的单个 WhatsApp 联系人或群聊发送消息（100% 强制人工确认卡片，严禁群发）",
      riskLevel: "external_send",
      inputSchema: z.object({
        jid: z.string().min(3).describe("目标 WhatsApp JID（须在当前空间已绑定范围内）"),
        text: z.string().min(1).max(4000).describe("消息正文"),
      }),
      async formatPreview(input, ctx) {
        const canonicalJid =
          runtimeBridge?.resolveCanonicalJid?.(ctx.accountId, input.jid) ?? input.jid;
        const target = resolveTargetDisplay(canonicalJid, ctx.boundScopes);
        return {
          summary: `发送 WhatsApp 消息给 ${target}`,
          fields: [
            { label: "接收方", value: target },
            {
              label: "消息正文",
              value: input.text,
              editable: true,
              fieldKey: "text",
            },
          ],
          warning: "将通过个人 WhatsApp 对外发送，发出后不可撤回。",
        };
      },
      async execute(input, ctx) {
        if (!runtimeBridge) {
          throw new Error("WhatsApp 独立长连接子进程未运行，请先重新连接。");
        }
        const canonicalJid =
          runtimeBridge.resolveCanonicalJid?.(ctx.accountId, input.jid) ?? input.jid;
        const allowed = ctx.boundScopes.some(
          (s) => s.externalId === canonicalJid,
        );
        if (!allowed) {
          throw new Error(
            `目标 ${input.jid} 未绑定到当前空间范围，已拦截越界发送。`,
          );
        }
        return runtimeBridge.sendMessage(ctx.accountId, {
          jid: canonicalJid,
          text: input.text,
        });
      },
    }),
  ],
};
