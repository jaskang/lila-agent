import type {
  ConnectorDefinition,
  DecryptedSecret,
  NormalizedExternalEvent,
  ScopeDescriptor,
} from "@lila/protocol";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { z } from "zod";
import {
  refreshOAuthSecretIfNeeded,
  runOAuthPkceFlow,
} from "../auth/oauth-helper.js";
import { defineConnectorAction } from "./action-helper.js";

const EMAIL_OAUTH_PROVIDERS = {
  outlook: {
    label: "Outlook / Microsoft 365",
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope:
      "offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send User.Read",
    extraAuthParams: { prompt: "select_account" },
    defaultEnvVar: "LILA_MICROSOFT_CLIENT_ID",
  },
  gmail: {
    label: "Gmail",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "https://mail.google.com/ https://www.googleapis.com/auth/userinfo.email",
    extraAuthParams: { access_type: "offline", prompt: "consent" },
    defaultEnvVar: "LILA_GOOGLE_CLIENT_ID",
  },
} as const;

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
  qq: {
    imapHost: "imap.qq.com",
    imapPort: 993,
    smtpHost: "smtp.qq.com",
    smtpPort: 465,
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

async function resolveEmailOAuthAccessToken(
  secret: DecryptedSecret,
): Promise<string | null> {
  if (secret.authMode !== "oauth_pkce") return null;
  const providerKey = secret.oauthProvider === "gmail" ? "gmail" : "outlook";
  const cfg = EMAIL_OAUTH_PROVIDERS[providerKey];
  return refreshOAuthSecretIfNeeded({
    secret,
    tokenUrl: cfg.tokenUrl,
    providerLabel: cfg.label,
    scope: cfg.scope,
  });
}

async function createImapClient(secret: DecryptedSecret): Promise<ImapFlow> {
  const host = secret.imapHost?.trim();
  const user = secret.user?.trim();
  const accessToken = await resolveEmailOAuthAccessToken(secret);
  const pass = secret.pass?.trim();
  if (!host || !user || (!pass && !accessToken)) {
    throw new Error("邮箱配置不完整，需要 IMAP 主机、账号以及 OAuth 授权或应用专用密码");
  }
  const port = Number(secret.imapPort || 993);
  return new ImapFlow({
    host,
    port,
    secure: port === 993,
    auth: accessToken ? { user, accessToken } : { user, pass: pass! },
    logger: false,
  });
}

async function fetchEmailAddressFromOAuth(
  provider: "gmail" | "outlook",
  accessToken: string,
): Promise<string | null> {
  try {
    if (provider === "gmail") {
      const resp = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { email?: string };
      return data.email?.trim() || null;
    }
    const resp = await fetch("https://graph.microsoft.com/v1.0/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      mail?: string;
      userPrincipalName?: string;
    };
    return data.mail?.trim() || data.userPrincipalName?.trim() || null;
  } catch {
    return null;
  }
}

export interface ParsedEmailSnippet {
  subject?: string;
  author?: string;
  body: string;
}

export async function extractEmailSnippet(
  rawSource: Buffer | undefined,
): Promise<ParsedEmailSnippet> {
  if (!rawSource || rawSource.length === 0) {
    return { body: "" };
  }
  try {
    const parsed = await simpleParser(rawSource, {
      skipImageLinks: true,
      skipTextToHtml: true,
      skipTextLinks: true,
      checksumAlgo: false,
    });
    const rawText =
      parsed.text?.trim() ||
      (typeof parsed.html === "string"
        ? parsed.html
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<[^>]+>/g, " ")
        : "");
    const body = rawText.replace(/\s+/g, " ").trim().slice(0, 800);
    const fromAddr = parsed.from?.value?.[0];
    const author = fromAddr?.name
      ? `${fromAddr.name} <${fromAddr.address ?? ""}>`
      : fromAddr?.address;
    return {
      subject: parsed.subject?.trim() || undefined,
      author: author || undefined,
      body,
    };
  } catch {
    // Drop raw headers before the first blank line as a fallback for malformed MIME
    const text = rawSource.toString("utf8");
    const bodyIdx = text.indexOf("\r\n\r\n");
    const body = (bodyIdx >= 0 ? text.slice(bodyIdx + 4) : text)
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 800);
    return { body };
  }
}

const EXCLUDED_EMAIL_SPECIAL_USE = new Set([
  "\\Junk",
  "\\Trash",
  "\\Drafts",
  "\\Sent",
  "\\All",
  "\\Flagged",
]);

const EXCLUDED_EMAIL_FOLDER_RE =
  /(^|\/)(spam|junk|trash|deleted|bin|drafts?|sent(\s+items|\s+mail)?|all\s+mail|starred|flagged|垃圾邮件|已删除|废纸篓|草稿箱?|已发送)(\/|$)/i;

function isSyncableEmailMailbox(box: {
  path: string;
  name?: string;
  specialUse?: string;
  flags?: Set<string>;
}): boolean {
  if (box.flags?.has("\\Noselect") || box.flags?.has("\\NonExistent")) {
    return false;
  }
  if (box.specialUse && EXCLUDED_EMAIL_SPECIAL_USE.has(box.specialUse)) {
    return false;
  }
  if (box.path.toLowerCase() === "inbox" || box.specialUse === "\\Inbox") {
    return true;
  }
  if (EXCLUDED_EMAIL_FOLDER_RE.test(box.path)) return false;
  if (box.name && EXCLUDED_EMAIL_FOLDER_RE.test(box.name)) return false;
  return true;
}

function parseEmailCursorMap(rawCursor?: string | null): Record<string, number> {
  if (!rawCursor) return {};
  const trimmed = rawCursor.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0) out[k] = n;
      }
      return out;
    } catch {
      return {};
    }
  }
  const asNum = Number(trimmed);
  return Number.isFinite(asNum) && asNum > 0 ? { INBOX: asNum } : {};
}

async function pollSingleEmailMailbox(
  client: ImapFlow,
  folderPath: string,
  lastUid: number,
  initialFetchLimit: number,
  scopeExternalId: string,
  events: NormalizedExternalEvent[],
): Promise<number> {
  const lock = await client.getMailboxLock(folderPath);
  try {
    const totalExists = client.mailbox ? client.mailbox.exists : 0;
    if (totalExists === 0) {
      return lastUid;
    }

    const range =
      lastUid > 0
        ? `${lastUid + 1}:*`
        : `${Math.max(1, totalExists - (initialFetchLimit - 1))}:*`;
    const useUid = lastUid > 0;

    let maxUid = lastUid;
    for await (const msg of client.fetch(
      range,
      { uid: true, envelope: true, source: { maxLength: 65536 } },
      { uid: useUid },
    )) {
      if (msg.uid <= lastUid) continue;
      if (msg.uid > maxUid) maxUid = msg.uid;

      const parsed = await extractEmailSnippet(msg.source);
      const fromAddr = msg.envelope?.from?.[0];
      const envelopeAuthor = fromAddr?.name
        ? `${fromAddr.name} <${fromAddr.address ?? ""}>`
        : fromAddr?.address;
      const author = parsed.author || envelopeAuthor || "未知发件人";
      const occurredAt =
        msg.envelope?.date instanceof Date
          ? msg.envelope.date.toISOString()
          : new Date().toISOString();

      events.push({
        externalId: `email:${folderPath}:uid:${msg.uid}`,
        scopeExternalId,
        eventType: "email",
        author,
        title: parsed.subject || msg.envelope?.subject || "（无主题）",
        body: parsed.body || "（邮件正文为空）",
        occurredAt,
        meta: {
          uid: msg.uid,
          folder: folderPath,
          messageId: msg.envelope?.messageId,
        },
      });
    }

    return maxUid;
  } finally {
    lock.release();
  }
}

export const emailConnector: ConnectorDefinition = {
  id: "email",
  displayName: "Email 邮箱",
  description:
    "基于 IMAPFlow 增量收信与 Nodemailer 发信，支持 QQ 邮箱、Gmail、Outlook 及常见企业邮预设，发信 100% 人工预览确认。",
  authMode: "credentials",
  ingestMode: "poll",
  promptHint:
    "发邮件或回复邮件直接调用 email_send_email 由系统弹出可编辑的预览确认卡片，不要先在对话里要求用户文字回复“确认”，也不要不调工具直接文字假装已出卡片。",

  auth: {
    async startAuth(params, emit, signal) {
      const authMode =
        typeof params.mode === "string" ? params.mode.trim() : "password";
      const presetKey =
        typeof params.preset === "string" ? params.preset.trim() : "";
      const preset = EMAIL_PROVIDER_PRESETS[presetKey];

      if (authMode === "oauth_pkce") {
        const providerKey: "gmail" | "outlook" =
          presetKey === "gmail" ? "gmail" : "outlook";
        const oauthCfg = EMAIL_OAUTH_PROVIDERS[providerKey];
        const presetHosts = EMAIL_PROVIDER_PRESETS[providerKey]!;
        const clientId =
          (typeof params.clientId === "string" ? params.clientId.trim() : "") ||
          process.env[oauthCfg.defaultEnvVar]?.trim() ||
          "";
        const clientSecret =
          typeof params.clientSecret === "string"
            ? params.clientSecret.trim()
            : "";

        if (!clientId) {
          throw new Error(
            `请填写 ${oauthCfg.label} 的 OAuth Client ID（或配置环境变量 ${oauthCfg.defaultEnvVar}）。`,
          );
        }

        const { tokens, expiresAt } = await runOAuthPkceFlow(
          {
            providerLabel: oauthCfg.label,
            authorizeUrl: oauthCfg.authorizeUrl,
            tokenUrl: oauthCfg.tokenUrl,
            clientId,
            clientSecret: clientSecret || undefined,
            scope: oauthCfg.scope,
            extraAuthParams: { ...oauthCfg.extraAuthParams },
            redirectHost: "127.0.0.1",
            callbackPath: "/oauth/callback",
          },
          emit,
          signal,
        );

        const resolvedUser =
          (typeof params.user === "string" ? params.user.trim() : "") ||
          (await fetchEmailAddressFromOAuth(providerKey, tokens.access_token)) ||
          "";
        if (!resolvedUser) {
          throw new Error("未能从 OAuth 账号自动获取邮箱地址，请填写邮箱账号后重试。");
        }

        const secret: DecryptedSecret = {
          authMode: "oauth_pkce",
          oauthProvider: providerKey,
          oauthClientId: clientId,
          ...(clientSecret ? { oauthClientSecret: clientSecret } : {}),
          token: tokens.access_token,
          ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
          ...(expiresAt ? { expiresAt } : {}),
          user: resolvedUser,
          imapHost: presetHosts.imapHost,
          imapPort: String(presetHosts.imapPort),
          smtpHost: presetHosts.smtpHost,
          smtpPort: String(presetHosts.smtpPort),
        };

        emit({
          type: "status",
          payload: { message: `正在使用 OAuth 连接 ${presetHosts.imapHost}…` },
        });
        const client = await createImapClient(secret);
        await client.connect();
        await client.logout();

        return {
          displayName: `Email · ${resolvedUser}`,
          secret,
          meta: {
            user: resolvedUser,
            imapHost: presetHosts.imapHost,
            smtpHost: presetHosts.smtpHost,
            authSource: `oauth_${providerKey}`,
          },
        };
      }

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
        authMode: "password",
        user,
        pass,
        imapHost,
        imapPort,
        smtpHost: smtpHost || imapHost.replace(/^imap\./, "smtp."),
        smtpPort,
      };

      emit({ type: "status", payload: { message: `正在连接 ${imapHost}…` } });
      const client = await createImapClient(secret);
      await client.connect();
      await client.logout();

      return {
        displayName: `Email · ${user}`,
        secret,
        meta: {
          user,
          imapHost,
          smtpHost: secret.smtpHost,
          authSource: "password",
        },
      };
    },

    async testConnection(secret) {
      try {
        const client = await createImapClient(secret);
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

  async listScopes(): Promise<ScopeDescriptor[]> {
    return [
      {
        externalId: "*",
        name: "全部邮件",
        scopeType: "account",
        meta: { mode: "all_normal_folders" },
      },
    ];
  },

  ingest: {
    async poll({ secret, scopes }) {
      const client = await createImapClient(secret);
      const events: NormalizedExternalEvent[] = [];
      const nextCursors: Record<string, string> = {};

      await client.connect();
      try {
        let cachedMailboxes: Awaited<ReturnType<typeof client.list>> | null = null;

        for (const scope of scopes) {
          const isWholeAccount =
            scope.externalId === "*" || scope.scopeType === "account";

          if (isWholeAccount) {
            if (!cachedMailboxes) {
              cachedMailboxes = await client.list();
            }
            const candidateFolders = cachedMailboxes
              .filter((box) => isSyncableEmailMailbox(box))
              .map((box) => box.path);
            const folders =
              candidateFolders.length > 0 ? candidateFolders : ["INBOX"];

            const cursorMap = parseEmailCursorMap(scope.syncCursor);
            const updatedCursorMap: Record<string, number> = { ...cursorMap };

            for (const folderPath of folders) {
              const lastUid = cursorMap[folderPath] ?? 0;
              const initialLimit =
                folderPath.toLowerCase() === "inbox" ? 15 : 5;
              try {
                const maxUid = await pollSingleEmailMailbox(
                  client,
                  folderPath,
                  lastUid,
                  initialLimit,
                  scope.externalId,
                  events,
                );
                updatedCursorMap[folderPath] = maxUid;
              } catch {
                // Skip unreadable or non-selectable folders without failing the whole account sync
              }
            }

            nextCursors[scope.id] = JSON.stringify(updatedCursorMap);
            continue;
          }

          const lastUid = scope.syncCursor ? Number(scope.syncCursor) : 0;
          const maxUid = await pollSingleEmailMailbox(
            client,
            scope.externalId,
            Number.isFinite(lastUid) ? lastUid : 0,
            15,
            scope.externalId,
            events,
          );
          nextCursors[scope.id] = String(maxUid);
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
        const client = await createImapClient(ctx.secret);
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
        const accessToken = await resolveEmailOAuthAccessToken(ctx.secret);
        const transporter = nodemailer.createTransport({
          host: ctx.secret.smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: accessToken
            ? {
                type: "OAuth2",
                user: ctx.secret.user,
                accessToken,
              }
            : {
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
