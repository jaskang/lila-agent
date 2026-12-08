import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ConnectorDefinition, ScopeDescriptor } from "@lila/protocol";
import { z } from "zod";
import { defineConnectorAction } from "./action-helper.js";

export interface WhatsAppRuntimeBridge {
  listChats(accountId: string): Promise<ScopeDescriptor[]>;
  sendMessage(
    accountId: string,
    params: { jid: string; text: string },
  ): Promise<{ jid: string; messageId: string | null }>;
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
    "基于 Baileys 独立隔离长连接扫码接入，默认静默入库、高优提醒、外发 100% 人工预览确认。",
  authMode: "qr_code",
  ingestMode: "stream",
  isolatedWorker: true,
  promptHint:
    "个人 WhatsApp 仅可向当前空间已绑定 Scope 内的联系人或群聊发单条消息，严禁批量群发；所有发信动作 100% 强制预览确认。",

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

  actions: [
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
        const target = resolveTargetDisplay(input.jid, ctx.boundScopes);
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
        const allowed = ctx.boundScopes.some(
          (s) => s.externalId === input.jid,
        );
        if (!allowed) {
          throw new Error(
            `目标 ${input.jid} 未绑定到当前空间范围，已拦截越界发送。`,
          );
        }
        return runtimeBridge.sendMessage(ctx.accountId, {
          jid: input.jid,
          text: input.text,
        });
      },
    }),
  ],
};
