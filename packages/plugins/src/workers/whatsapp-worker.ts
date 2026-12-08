import { chmodSync, mkdirSync } from "node:fs";
import type { NormalizedExternalEvent, ScopeDescriptor } from "@lila/protocol";
import {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  useMultiFileAuthState,
  type WASocket,
} from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";
import type {
  ParentToWorkerMessage,
  WorkerToParentMessage,
} from "./ipc-protocol.js";

function emitToParent(msg: WorkerToParentMessage): void {
  if (typeof process.send === "function") {
    process.send(msg);
  }
}

let socket: WASocket | null = null;
let currentAuthDir: string | null = null;
let isStopping = false;
let isConnected = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;

const knownChats = new Map<string, ScopeDescriptor>();

function upsertKnownChat(jid: string, name?: string | null): void {
  if (!jid || jid === "status@broadcast" || jid.endsWith("@newsletter")) return;
  const isGroup = jid.endsWith("@g.us");
  const existing = knownChats.get(jid);
  const displayName =
    name?.trim() ||
    existing?.name ||
    jid.replace(/@(s\.whatsapp\.net|g\.us|lid)$/, "");
  knownChats.set(jid, {
    externalId: jid,
    name: displayName,
    scopeType: isGroup ? "group" : "chat",
    meta: { isGroup },
  });
}

function extractMessageText(message: Record<string, unknown> | null | undefined): string {
  if (!message) return "";
  if (typeof message.conversation === "string") {
    return message.conversation;
  }
  const ext = message.extendedTextMessage as { text?: string } | undefined;
  if (ext?.text) return ext.text;
  const img = message.imageMessage as { caption?: string } | undefined;
  if (img) return img.caption ? `[图片] ${img.caption}` : "[图片]";
  const doc = message.documentMessage as { fileName?: string; caption?: string } | undefined;
  if (doc) {
    return doc.caption
      ? `[文件:${doc.fileName ?? "附件"}] ${doc.caption}`
      : `[文件:${doc.fileName ?? "附件"}]`;
  }
  const audio = message.audioMessage;
  if (audio) return "[语音消息]";
  const video = message.videoMessage as { caption?: string } | undefined;
  if (video) return video.caption ? `[视频] ${video.caption}` : "[视频]";
  return "";
}

async function startSocket(authDir: string): Promise<void> {
  if (isStopping) return;
  currentAuthDir = authDir;
  mkdirSync(authDir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(authDir, 0o700);
  } catch {
    // Ignore on platforms without POSIX chmod
  }

  emitToParent({
    type: "status",
    authState: reconnectAttempt > 0 ? "reconnecting" : "connecting",
    detail: "正在连接 WhatsApp 多设备服务…",
  });

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({
    version: [2, 3000, 1015901307] as [number, number, number],
  }));

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    browser: Browsers.macOS("Lila Desktop"),
    syncFullHistory: false,
    markOnlineOnConnect: false,
    printQRInTerminal: false,
  });
  socket = sock;

  sock.ev.on("creds.update", () => {
    void saveCreds();
  });

  sock.ev.on("connection.update", (update) => {
    if (socket !== sock) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      void QRCode.toDataURL(qr, { width: 256, margin: 2 })
        .then((qrDataUrl) => {
          emitToParent({ type: "qr", qrText: qr, qrDataUrl });
        })
        .catch(() => {
          emitToParent({ type: "qr", qrText: qr, qrDataUrl: "" });
        });
    }

    if (connection === "open") {
      isConnected = true;
      reconnectAttempt = 0;
      const userId = sock.user?.id?.split(":")[0] ?? "";
      const userName = sock.user?.name?.trim();
      const displayName = userName
        ? `WhatsApp · ${userName}`
        : userId
          ? `WhatsApp · +${userId}`
          : "WhatsApp（已连接）";

      emitToParent({
        type: "status",
        authState: "connected",
        displayName,
        detail: "长连接在线",
      });

      // Populate participating groups once on connect for Scope binding
      void sock
        .groupFetchAllParticipating()
        .then((groups) => {
          for (const [jid, meta] of Object.entries(groups)) {
            upsertKnownChat(jid, meta.subject);
          }
        })
        .catch(() => undefined);
    }

    if (connection === "close") {
      isConnected = false;
      const statusCode = (
        lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
      )?.output?.statusCode;

      if (isStopping) return;

      if (statusCode === DisconnectReason.loggedOut) {
        emitToParent({
          type: "status",
          authState: "reauth_required",
          detail: "WhatsApp 会话已登出，请重新扫码绑定。",
        });
        return;
      }

      const delayMs = Math.min(30000, 2000 * 2 ** reconnectAttempt);
      reconnectAttempt += 1;
      emitToParent({
        type: "status",
        authState: "reconnecting",
        detail: `连接断开（code=${statusCode ?? "unknown"}），${Math.round(delayMs / 1000)} 秒后自动重连…`,
      });

      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (currentAuthDir && !isStopping) {
          void startSocket(currentAuthDir).catch((err) => {
            emitToParent({
              type: "status",
              authState: "error",
              detail: err instanceof Error ? err.message : String(err),
            });
          });
        }
      }, delayMs);
    }
  });

  sock.ev.on("chats.upsert", (chats) => {
    for (const chat of chats) {
      if (chat.id) {
        upsertKnownChat(chat.id, chat.name);
      }
    }
  });

  sock.ev.on("contacts.upsert", (contacts) => {
    for (const contact of contacts) {
      if (contact.id) {
        upsertKnownChat(contact.id, contact.notify || contact.name);
      }
    }
  });

  sock.ev.on("groups.update", (updates) => {
    for (const g of updates) {
      if (g.id && g.subject) {
        upsertKnownChat(g.id, g.subject);
      }
    }
  });

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    // Only ingest live incoming notifications to avoid flooding history
    if (type !== "notify") return;
    for (const msg of messages) {
      const remoteJid = msg.key.remoteJid;
      if (!remoteJid || remoteJid === "status@broadcast") continue;
      if (msg.key.fromMe) continue;

      const text = extractMessageText(
        msg.message as Record<string, unknown> | undefined,
      );
      if (!text.trim()) continue;

      const pushName = msg.pushName?.trim();
      if (!remoteJid.endsWith("@g.us")) {
        upsertKnownChat(remoteJid, pushName);
      } else {
        upsertKnownChat(remoteJid);
      }

      const tsSeconds = Number(msg.messageTimestamp ?? Math.floor(Date.now() / 1000));
      const occurredAt = new Date(tsSeconds * 1000).toISOString();
      const chatName = knownChats.get(remoteJid)?.name ?? remoteJid;
      const author = pushName
        ? remoteJid.endsWith("@g.us")
          ? `${chatName} · ${pushName}`
          : pushName
        : chatName;

      const event: NormalizedExternalEvent = {
        externalId: `wa:${remoteJid}:${msg.key.id ?? tsSeconds}`,
        scopeExternalId: remoteJid,
        eventType: "message",
        author,
        title: remoteJid.endsWith("@g.us") ? chatName : undefined,
        body: text.slice(0, 2000),
        occurredAt,
        meta: {
          jid: remoteJid,
          messageId: msg.key.id,
          participant: msg.key.participant,
        },
      };

      emitToParent({ type: "incoming_event", event });
    }
  });
}

async function handleRpc(
  reqId: string,
  method: "list_chats" | "send_message" | "logout",
  params: Record<string, unknown> = {},
): Promise<void> {
  try {
    if (method === "list_chats") {
      if (socket && isConnected) {
        const groups = await socket.groupFetchAllParticipating().catch(() => ({}));
        for (const [jid, meta] of Object.entries(groups)) {
          upsertKnownChat(jid, meta.subject);
        }
      }
      emitToParent({
        type: "rpc_response",
        reqId,
        ok: true,
        data: Array.from(knownChats.values()),
      });
      return;
    }

    if (method === "send_message") {
      if (!socket || !isConnected) {
        throw new Error("WhatsApp 长连接尚未就绪，请先扫码连接。");
      }
      const jid = typeof params.jid === "string" ? params.jid.trim() : "";
      const text = typeof params.text === "string" ? params.text.trim() : "";
      if (!jid || !text) {
        throw new Error("发送 WhatsApp 消息需要指定目标 JID 与消息正文。");
      }
      if (text.length > 4000) {
        throw new Error("单条 WhatsApp 消息不能超过 4000 字符。");
      }
      const sent = await socket.sendMessage(jid, { text });
      emitToParent({
        type: "rpc_response",
        reqId,
        ok: true,
        data: {
          jid,
          messageId: sent?.key?.id ?? null,
        },
      });
      return;
    }

    if (method === "logout") {
      isStopping = true;
      if (socket) {
        await socket.logout().catch(() => undefined);
      }
      emitToParent({
        type: "rpc_response",
        reqId,
        ok: true,
        data: { loggedOut: true },
      });
      return;
    }
  } catch (err) {
    emitToParent({
      type: "rpc_response",
      reqId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

process.on("message", (raw: ParentToWorkerMessage) => {
  if (!raw || typeof raw !== "object") return;
  switch (raw.type) {
    case "ping":
      emitToParent({ type: "pong", ts: raw.ts });
      return;
    case "start":
      isStopping = false;
      void startSocket(raw.authDir).catch((err) => {
        emitToParent({
          type: "status",
          authState: "error",
          detail: err instanceof Error ? err.message : String(err),
        });
      });
      return;
    case "rpc":
      void handleRpc(raw.reqId, raw.method, raw.params);
      return;
    case "stop":
      isStopping = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      socket?.end(undefined);
      process.exit(0);
  }
});

emitToParent({ type: "ready" });
