import type {
  ConnectorDefinition,
  DecryptedSecret,
  NormalizedExternalEvent,
  ScopeDescriptor,
} from "@lila/protocol";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import { z } from "zod";
import { defineConnectorAction } from "./action-helper.js";

export interface EmailPresetConfig {
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

export const EMAIL_PROVIDER_PRESETS: Record<string, EmailPresetConfig> = {
  gmail: {
    imapHost: "imap.gmail.com",
    imapPort: 993,
    smtpHost: "smtp.gmail.com",
    smtpPort: 465,
  },
  outlook: {
    imapHost: "outlook.office365.com",
    imapPort: 993,
    smtpHost: "smtp.office365.com",
    smtpPort: 587,
  },
  qq_exmail: {
    imapHost: "imap.exmail.qq.com",
    imapPort: 993,
    smtpHost: "smtp.exmail.qq.com",
    smtpPort: 465,
  },
  aliyun: {
    imapHost: "imap.qiye.aliyun.com",
    imapPort: 993,
    smtpHost: "smtp.qiye.aliyun.com",
    smtpPort: 465,
  },
  netease: {
    imapHost: "imap.163.com",
    imapPort: 993,
    smtpHost: "smtp.163.com",
    smtpPort: 465,
  },
};

function createImapClient(secret: DecryptedSecret): ImapFlow {
  const host = secret.imapHost?.trim();
  const user = secret.user?.trim();
  const pass = secret.pass?.trim();
  if (!host || !user || !pass) {
    throw new Error("邮箱配置不完整，需要 IMAP 主机、账号与应用专用密码");
  }
  const port = Number(secret.imapPort || 993);
  return new ImapFlow({
    host,
    port,
    secure: port === 993,
    auth: { user, pass },
    logger: false,
  });
}

function extractPlainSnippet(rawSource: Buffer | undefined): string {
  if (!rawSource) return "";
  const text = rawSource.toString("utf8");
  // Drop raw headers before the first blank line
  const bodyIdx = text.indexOf("\r\n\r\n");
  const body = bodyIdx >= 0 ? text.slice(bodyIdx + 4) : text;
  return body
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 800);
}

export const emailConnector: ConnectorDefinition = {
  id: "email",
  displayName: "Email 邮箱",
  description:
    "基于 IMAPFlow 增量收信与 Nodemailer 发信，支持常见企业邮预设，发信 100% 人工预览确认。",
  authMode: "credentials",
  ingestMode: "poll",
  promptHint:
    "发邮件或回复邮件均为高风险外发动作，100% 经过用户预览确认后发出。",

  auth: {
    async startAuth(params, emit) {
      const presetKey =
        typeof params.preset === "string" ? params.preset.trim() : "";
      const preset = EMAIL_PROVIDER_PRESETS[presetKey];
      const user = typeof params.user === "string" ? params.user.trim() : "";
      const pass = typeof params.pass === "string" ? params.pass.trim() : "";
      const imapHost =
        (typeof params.imapHost === "string" ? params.imapHost.trim() : "") ||
        preset?.imapHost ||
        "";
      const imapPort = String(
        params.imapPort || preset?.imapPort || 993,
      );
      const smtpHost =
        (typeof params.smtpHost === "string" ? params.smtpHost.trim() : "") ||
        preset?.smtpHost ||
        "";
      const smtpPort = String(
        params.smtpPort || preset?.smtpPort || 465,
      );

      if (!user || !pass || !imapHost) {
        throw new Error("请填写邮箱账号、应用密码和 IMAP 主机地址");
      }

      const secret: DecryptedSecret = {
        user,
        pass,
        imapHost,
        imapPort,
        smtpHost: smtpHost || imapHost.replace(/^imap\./, "smtp."),
        smtpPort,
      };

      emit({ type: "status", payload: { message: `正在连接 ${imapHost}…` } });
      const client = createImapClient(secret);
      await client.connect();
      await client.logout();

      return {
        displayName: `Email · ${user}`,
        secret,
        meta: {
          user,
          imapHost,
          smtpHost: secret.smtpHost,
        },
      };
    },

    async testConnection(secret) {
      const client = createImapClient(secret);
      try {
        await client.connect();
        await client.logout();
        return { ok: true, displayName: `Email · ${secret.user}` };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  },

  async listScopes(secret): Promise<ScopeDescriptor[]> {
    const client = createImapClient(secret);
    await client.connect();
    try {
      const mailboxes = await client.list();
      return mailboxes.map((box) => ({
        externalId: box.path,
        name: box.name || box.path,
        scopeType: "folder",
        meta: { specialUse: box.specialUse },
      }));
    } finally {
      await client.logout();
    }
  },

  ingest: {
    async poll({ secret, scopes }) {
      const client = createImapClient(secret);
      const events: NormalizedExternalEvent[] = [];
      const nextCursors: Record<string, string> = {};

      await client.connect();
      try {
        for (const scope of scopes) {
          const lock = await client.getMailboxLock(scope.externalId);
          try {
            const lastUid = scope.syncCursor ? Number(scope.syncCursor) : 0;
            const totalExists = client.mailbox ? client.mailbox.exists : 0;
            if (totalExists === 0) {
              nextCursors[scope.id] = scope.syncCursor ?? "0";
              continue;
            }

            const range =
              lastUid > 0
                ? `${lastUid + 1}:*`
                : `${Math.max(1, totalExists - 14)}:*`;
            const useUid = lastUid > 0;

            let maxUid = lastUid;
            for await (const msg of client.fetch(
              range,
              { uid: true, envelope: true, source: { maxLength: 8192 } },
              { uid: useUid },
            )) {
              if (msg.uid <= lastUid) continue;
              if (msg.uid > maxUid) maxUid = msg.uid;

              const fromAddr = msg.envelope?.from?.[0];
              const author = fromAddr?.name
                ? `${fromAddr.name} <${fromAddr.address ?? ""}>`
                : fromAddr?.address ?? "未知发件人";
              const occurredAt =
                msg.envelope?.date instanceof Date
                  ? msg.envelope.date.toISOString()
                  : new Date().toISOString();

              events.push({
                externalId: `email:${scope.externalId}:uid:${msg.uid}`,
                scopeExternalId: scope.externalId,
                eventType: "email",
                author,
                title: msg.envelope?.subject || "（无主题）",
                body: extractPlainSnippet(msg.source) || "（邮件正文为空）",
                occurredAt,
                meta: {
                  uid: msg.uid,
                  folder: scope.externalId,
                  messageId: msg.envelope?.messageId,
                },
              });
            }

            nextCursors[scope.id] = String(maxUid);
          } finally {
            lock.release();
          }
        }
      } finally {
        await client.logout();
      }

      return { events, nextCursors };
    },
  },

  actions: [
    defineConnectorAction({
      name: "search_emails",
      description: "按主题关键词检索指定邮箱文件夹中的近期邮件",
      riskLevel: "read",
      inputSchema: z.object({
        folder: z.string().optional().default("INBOX"),
        query: z.string().min(1),
        limit: z.number().int().min(1).max(20).optional().default(10),
      }),
      async execute(input, ctx) {
        const client = createImapClient(ctx.secret);
        await client.connect();
        try {
          const lock = await client.getMailboxLock(input.folder);
          try {
            const uids = await client.search({ subject: input.query }, { uid: true });
            const targetUids = (Array.isArray(uids) ? uids : []).slice(-input.limit);
            if (targetUids.length === 0) return [];
            const results: Array<{
              uid: number;
              subject: string;
              from: string;
              date: string;
            }> = [];
            for await (const msg of client.fetch(
              targetUids,
              { uid: true, envelope: true },
              { uid: true },
            )) {
              const fromAddr = msg.envelope?.from?.[0];
              results.push({
                uid: msg.uid,
                subject: msg.envelope?.subject || "（无主题）",
                from: fromAddr?.address ?? "unknown",
                date:
                  msg.envelope?.date instanceof Date
                    ? msg.envelope.date.toISOString()
                    : "",
              });
            }
            return results;
          } finally {
            lock.release();
          }
        } finally {
          await client.logout();
        }
      },
    }),

    defineConnectorAction({
      name: "send_email",
      description: "起草并发送外部邮件（100% 强制人工确认后发送）",
      riskLevel: "external_send",
      inputSchema: z.object({
        to: z.string().min(3),
        subject: z.string().min(1),
        body: z.string().min(1),
        cc: z.string().optional(),
      }),
      async formatPreview(input) {
        return {
          summary: `发送邮件给 ${input.to}`,
          fields: [
            { label: "收件人", value: input.to },
            ...(input.cc ? [{ label: "抄送", value: input.cc }] : []),
            { label: "主题", value: input.subject, editable: true, fieldKey: "subject" },
            { label: "正文", value: input.body, editable: true, fieldKey: "body" },
          ],
          warning: "将通过工作邮箱对外发送邮件，发出后不可撤回。",
        };
      },
      async execute(input, ctx) {
        const smtpPort = Number(ctx.secret.smtpPort || 465);
        const transporter = nodemailer.createTransport({
          host: ctx.secret.smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: {
            user: ctx.secret.user,
            pass: ctx.secret.pass,
          },
        });
        const info = await transporter.sendMail({
          from: ctx.secret.user,
          to: input.to,
          cc: input.cc,
          subject: input.subject,
          text: input.body,
        });
        return { messageId: info.messageId, accepted: info.accepted };
      },
    }),
  ],
};
