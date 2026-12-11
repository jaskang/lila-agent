import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { NormalizedExternalEvent, ScopeDescriptor } from "@lila/protocol";
import {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeWASocket,
  useMultiFileAuthState,
  type WAMessage,
  type WAMessageKey,
  type WASocket,
} from "@whiskeysockets/baileys";
import pino from "pino";
import QRCode from "qrcode";
import type {
  ParentToWorkerMessage,
  WorkerToParentMessage,
} from "./ipc-protocol.js";
import {
  extractBareWhatsAppId,
  formatPhoneFallback,
  isGroupJid,
  isPureNumericDisplayName,
  normalizeDirectJid,
  pickPreferredChatName,
  WhatsAppIdentityStore,
  type WhatsAppIdKind,
} from "./whatsapp-jid.js";

function emitToParent(msg: WorkerToParentMessage): void {
  if (typeof process.send === "function") {
    process.send(msg);
  }
}

interface CachedWaMessage {
  canonicalJid: string;
  messageId: string;
  event: NormalizedExternalEvent;
  timestampMs: number;
  key: {
    remoteJid: string;
    id: string;
    fromMe: boolean;
    participant?: string;
  };
}

interface PersistedContactCache {
  names: Record<string, string>;
  links: Array<[string, string]>;
  kinds?: Record<string, WhatsAppIdKind>;
}

const MAX_MESSAGES_PER_CHAT = 150;
const MAX_CACHED_CHATS = 300;
const HISTORY_BATCH_SIZE = 80;
const CONTACTS_CACHE_FILENAME = "contacts-cache.json";

let socket: WASocket | null = null;
let currentAuthDir: string | null = null;
let isStopping = false;
let isConnected = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let contactsFlushTimer: ReturnType<typeof setTimeout> | null = null;

const knownChats = new Map<string, ScopeDescriptor>();
const contactNames = new Map<string, string>();
const identity = new WhatsAppIdentityStore();
const recentHistoryByJid = new Map<string, CachedWaMessage[]>();
const historyWaiters = new Map<string, Set<() => void>>();

function extractBareId(jidOrDigits: string | null | undefined): string {
  return extractBareWhatsAppId(jidOrDigits);
}

function isPureNumericName(name: string): boolean {
  return isPureNumericDisplayName(name);
}

function propagateNamesAcrossCluster(seedId: string): boolean {
  const cluster = identity.getConnectedBareIds(seedId);
  if (cluster.length <= 1) return false;

  let bestName: string | undefined;
  for (const id of cluster) {
    const candidate = contactNames.get(id);
    if (candidate && !isPureNumericName(candidate)) {
      bestName = candidate;
      break;
    }
  }
  if (!bestName) return false;

  let changed = false;
  for (const id of cluster) {
    if (!contactNames.has(id)) {
      contactNames.set(id, bestName);
      changed = true;
    }
  }
  return changed;
}

function consolidateLocalChatCachesForCluster(seedId: string): void {
  const cluster = identity.getConnectedBareIds(seedId);
  if (cluster.length <= 1) return;

  const sampleJid = `${cluster[0]}@lid`;
  const canonicalJid = identity.resolveCanonicalJid(sampleJid);
  if (!canonicalJid || isGroupJid(canonicalJid)) return;

  const aliasJids = identity.getAliasJids(canonicalJid);

  // 1. Merge knownChats entries under canonicalJid
  let mergedChat: ScopeDescriptor | null = knownChats.get(canonicalJid) ?? null;
  for (const aliasJid of aliasJids) {
    if (aliasJid === canonicalJid) continue;
    const oldChat = knownChats.get(aliasJid);
    if (!oldChat) continue;
    knownChats.delete(aliasJid);
    mergedChat = {
      externalId: canonicalJid,
      name: pickPreferredChatName(
        mergedChat?.name,
        oldChat.name,
        resolveDisplayName(canonicalJid),
        canonicalJid,
      ),
      scopeType: "chat",
      meta: {
        ...(oldChat.meta ?? {}),
        ...(mergedChat?.meta ?? {}),
        isGroup: false,
      },
    };
  }
  if (mergedChat) {
    knownChats.set(canonicalJid, mergedChat);
  }

  // 2. Merge recentHistoryByJid buckets under canonicalJid
  for (const aliasJid of aliasJids) {
    if (aliasJid === canonicalJid) continue;
    const oldBucket = recentHistoryByJid.get(aliasJid);
    if (!oldBucket || oldBucket.length === 0) continue;
    recentHistoryByJid.delete(aliasJid);
    for (const item of oldBucket) {
      recordCachedMessage({
        ...item,
        canonicalJid,
        event: {
          ...item.event,
          externalId: `wa:${canonicalJid}:${item.messageId}`,
          scopeExternalId: canonicalJid,
          meta: {
            ...(item.event.meta ?? {}),
            jid: canonicalJid,
          },
        },
      });
    }
  }
}

function linkAliases(
  idA: string | null | undefined,
  idB: string | null | undefined,
): boolean {
  const linked = identity.linkAliases(idA, idB);
  const bareA = extractBareId(idA);
  const propagated = bareA ? propagateNamesAcrossCluster(bareA) : false;
  if (linked && bareA) {
    consolidateLocalChatCachesForCluster(bareA);
  }
  if (linked || propagated) {
    scheduleContactsSync();
  }
  return linked || propagated;
}

function linkLidAndPn(
  lid: string | null | undefined,
  pn: string | null | undefined,
): boolean {
  const linked = identity.linkLidAndPn(lid, pn);
  const barePn = extractBareId(pn) || extractBareId(lid);
  const propagated = barePn ? propagateNamesAcrossCluster(barePn) : false;
  if (linked && barePn) {
    consolidateLocalChatCachesForCluster(barePn);
  }
  if (linked || propagated) {
    scheduleContactsSync();
  }
  return linked || propagated;
}

function upsertContactName(
  jidOrDigits: string | null | undefined,
  name?: string | null,
  priority: "high" | "normal" = "normal",
): boolean {
  identity.registerKind(jidOrDigits);
  const bare = extractBareId(jidOrDigits);
  const cleanName = name?.trim();
  if (!bare || !cleanName || isPureNumericName(cleanName)) return false;

  const existing = contactNames.get(bare);
  if (existing === cleanName) return false;
  if (existing && priority === "normal") return false;

  contactNames.set(bare, cleanName);
  const cluster = identity.getConnectedBareIds(bare);
  for (const peer of cluster) {
    if (peer === bare) continue;
    if (priority === "high" || !contactNames.has(peer)) {
      contactNames.set(peer, cleanName);
    }
  }
  scheduleContactsSync();
  return true;
}

function recordContactObject(contact: {
  id?: string | null;
  lid?: string | null;
  phoneNumber?: string | null;
  name?: string | null;
  notify?: string | null;
  verifiedName?: string | null;
}): void {
  if (contact.lid) identity.registerKind(contact.lid, "lid");
  if (contact.phoneNumber) identity.registerKind(contact.phoneNumber, "pn");
  if (contact.id) identity.registerKind(contact.id);

  if (contact.lid && contact.phoneNumber) {
    linkLidAndPn(contact.lid, contact.phoneNumber);
  }

  const rawIds = [contact.id, contact.lid, contact.phoneNumber].filter(
    (v): v is string => Boolean(v && extractBareId(v)),
  );
  for (let i = 0; i < rawIds.length; i += 1) {
    for (let j = i + 1; j < rawIds.length; j += 1) {
      linkAliases(rawIds[i], rawIds[j]);
    }
  }

  // Saved address-book `name` has higher priority than self-chosen `notify`
  const highName = contact.name?.trim();
  const normalName = contact.notify?.trim() || contact.verifiedName?.trim();
  for (const id of rawIds) {
    if (highName) {
      upsertContactName(id, highName, "high");
    } else if (normalName) {
      upsertContactName(id, normalName, "normal");
    }
  }
}

function resolveDisplayName(jidOrDigits: string | null | undefined): string | null {
  const bare = extractBareId(jidOrDigits);
  if (!bare) return null;

  const direct = contactNames.get(bare);
  if (direct) return direct;

  for (const peer of identity.getConnectedBareIds(bare)) {
    const peerName = contactNames.get(peer);
    if (peerName) return peerName;
  }

  return null;
}

function getSelfInfo(): { name?: string; phone?: string; lid?: string } {
  const phone = extractBareId(socket?.user?.id);
  const lid = extractBareId(
    (socket?.user as { lid?: string } | undefined)?.lid,
  );
  const name = socket?.user?.name?.trim() || undefined;
  return {
    ...(name ? { name } : {}),
    ...(phone ? { phone } : {}),
    ...(lid ? { lid } : {}),
  };
}

function getSelfMentionIds(): Set<string> {
  const ids = new Set<string>();
  const info = getSelfInfo();
  if (info.phone) {
    ids.add(info.phone);
    ids.add(`${info.phone}@s.whatsapp.net`);
  }
  if (info.lid) {
    ids.add(info.lid);
    ids.add(`${info.lid}@lid`);
  }
  return ids;
}

function buildResolvedContactMap(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [bare, name] of contactNames.entries()) {
    if (bare && name) {
      out[bare] = name;
    }
  }
  for (const [a, b] of identity.exportLinkPairs()) {
    for (const bare of [a, b]) {
      if (out[bare]) continue;
      const cluster = identity.getConnectedBareIds(bare);
      for (const peer of cluster) {
        const peerName = contactNames.get(peer);
        if (peerName) {
          out[bare] = peerName;
          break;
        }
      }
      // If no display name exists yet, fall back to a linked real phone number instead of opaque 14-digit LID
      if (!out[bare]) {
        for (const peer of cluster) {
          const phone = formatPhoneFallback(peer);
          if (phone) {
            out[bare] = phone;
            break;
          }
        }
      }
    }
  }
  return out;
}

function loadContactsAndLidMappingsFromDisk(authDir: string): void {
  // 1. Load our own persisted contacts cache (survives restarts)
  const cachePath = join(authDir, CONTACTS_CACHE_FILENAME);
  if (existsSync(cachePath)) {
    try {
      const raw = JSON.parse(
        readFileSync(cachePath, "utf8"),
      ) as Partial<PersistedContactCache>;
      for (const [id, kind] of Object.entries(raw.kinds ?? {})) {
        if (kind === "pn" || kind === "lid") {
          identity.registerKind(id, kind);
        }
      }
      for (const [a, b] of raw.links ?? []) {
        linkAliases(a, b);
      }
      for (const [id, name] of Object.entries(raw.names ?? {})) {
        upsertContactName(id, name, "normal");
      }
    } catch {
      // Ignore corrupt cache
    }
  }

  // 2. Load Baileys' own lid-mapping-*.json files so LID <-> phone resolution works immediately
  try {
    const files = readdirSync(authDir);
    for (const file of files) {
      if (!file.startsWith("lid-mapping-") || !file.endsWith(".json")) continue;
      const body = file.slice("lid-mapping-".length, -".json".length);
      if (!body) continue;
      try {
        const parsed = JSON.parse(readFileSync(join(authDir, file), "utf8"));
        if (typeof parsed !== "string" || !parsed.trim()) continue;
        if (body.endsWith("_reverse")) {
          // lid-mapping-<lid>_reverse.json stores the corresponding PN
          const lid = body.slice(0, -"_reverse".length);
          linkLidAndPn(lid, parsed);
        } else {
          // lid-mapping-<pn>.json stores the corresponding LID
          linkLidAndPn(parsed, body);
        }
      } catch {
        // Ignore unreadable single file
      }
    }
  } catch {
    // Ignore missing auth dir
  }
}

function persistContactsCache(): void {
  if (!currentAuthDir) return;
  const cachePath = join(currentAuthDir, CONTACTS_CACHE_FILENAME);
  const payload: PersistedContactCache = {
    names: buildResolvedContactMap(),
    links: identity.exportLinkPairs(),
    kinds: identity.exportKnownKinds(),
  };

  try {
    writeFileSync(cachePath, JSON.stringify(payload), {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch {
    // Best-effort cache write
  }
}

function scheduleContactsSync(): void {
  if (contactsFlushTimer) return;
  contactsFlushTimer = setTimeout(() => {
    contactsFlushTimer = null;
    persistContactsCache();
    const map = buildResolvedContactMap();
    const canonicalAliases = identity.buildCanonicalAliasMap();
    if (
      Object.keys(map).length > 0 ||
      Object.keys(canonicalAliases).length > 0
    ) {
      emitToParent({
        type: "contacts_updated",
        contactNames: map,
        ...(Object.keys(canonicalAliases).length > 0 ? { canonicalAliases } : {}),
        selfInfo: getSelfInfo(),
      });
    }
  }, 600);
}

function resolveMentionsInText(text: string): string {
  return text.replace(/@(\d{6,20})\b/g, (full, digits: string) => {
    const resolved = resolveDisplayName(digits);
    return resolved ? `@${resolved}` : full;
  });
}

function upsertKnownChat(jid: string, name?: string | null): void {
  const normalized = normalizeDirectJid(jid);
  if (!normalized || normalized === "status@broadcast" || normalized.endsWith("@newsletter")) return;
  const canonicalJid = identity.resolveCanonicalJid(normalized);
  const isGroup = isGroupJid(canonicalJid);
  const existing = knownChats.get(canonicalJid);
  const displayName = pickPreferredChatName(
    existing?.name,
    name ?? undefined,
    resolveDisplayName(canonicalJid) ?? resolveDisplayName(normalized),
    canonicalJid,
  );
  knownChats.set(canonicalJid, {
    externalId: canonicalJid,
    name: displayName,
    scopeType: isGroup ? "group" : "chat",
    meta: { isGroup },
  });
}

function unwrapMessageContent(
  message: Record<string, unknown> | null | undefined,
  depth = 0,
): Record<string, unknown> | null {
  if (!message || depth > 5) return null;

  const ephemeral = message.ephemeralMessage as
    | { message?: Record<string, unknown> }
    | undefined;
  if (ephemeral?.message) {
    return unwrapMessageContent(ephemeral.message, depth + 1);
  }

  const viewOnce = message.viewOnceMessage as
    | { message?: Record<string, unknown> }
    | undefined;
  if (viewOnce?.message) {
    return unwrapMessageContent(viewOnce.message, depth + 1);
  }

  const viewOnceV2 = message.viewOnceMessageV2 as
    | { message?: Record<string, unknown> }
    | undefined;
  if (viewOnceV2?.message) {
    return unwrapMessageContent(viewOnceV2.message, depth + 1);
  }

  const docWithCaption = message.documentWithCaptionMessage as
    | { message?: Record<string, unknown> }
    | undefined;
  if (docWithCaption?.message) {
    return unwrapMessageContent(docWithCaption.message, depth + 1);
  }

  const edited = message.editedMessage as
    | { message?: Record<string, unknown> }
    | undefined;
  if (edited?.message) {
    return unwrapMessageContent(edited.message, depth + 1);
  }

  return message;
}

function extractMessageText(
  rawMessage: Record<string, unknown> | null | undefined,
): string {
  const message = unwrapMessageContent(rawMessage);
  if (!message) return "";

  if (typeof message.conversation === "string") {
    return message.conversation;
  }
  const ext = message.extendedTextMessage as { text?: string } | undefined;
  if (ext?.text) return ext.text;
  const img = message.imageMessage as { caption?: string } | undefined;
  if (img) return img.caption ? `[图片] ${img.caption}` : "[图片]";
  const doc = message.documentMessage as
    | { fileName?: string; caption?: string }
    | undefined;
  if (doc) {
    return doc.caption
      ? `[文件:${doc.fileName ?? "附件"}] ${doc.caption}`
      : `[文件:${doc.fileName ?? "附件"}]`;
  }
  if (message.audioMessage) return "[语音消息]";
  const video = message.videoMessage as { caption?: string } | undefined;
  if (video) return video.caption ? `[视频] ${video.caption}` : "[视频]";
  if (message.stickerMessage) return "[贴纸]";
  const poll = (message.pollCreationMessage ?? message.pollCreationMessageV3) as
    | { name?: string }
    | undefined;
  if (poll?.name) return `[投票] ${poll.name}`;
  return "";
}

function parseTimestampMs(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === "string") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed > 1e12 ? parsed : parsed * 1000;
    }
  }
  if (
    raw &&
    typeof raw === "object" &&
    "toNumber" in raw &&
    typeof (raw as { toNumber: () => number }).toNumber === "function"
  ) {
    const num = (raw as { toNumber: () => number }).toNumber();
    if (Number.isFinite(num) && num > 0) {
      return num > 1e12 ? num : num * 1000;
    }
  }
  return Date.now();
}

function extractMentionedJids(
  rawMessage: Record<string, unknown> | null | undefined,
): string[] {
  const message = unwrapMessageContent(rawMessage);
  if (!message) return [];
  const holders = [
    message.extendedTextMessage,
    message.imageMessage,
    message.videoMessage,
    message.documentMessage,
  ] as Array<{ contextInfo?: { mentionedJid?: unknown } } | undefined>;

  const result = new Set<string>();
  for (const holder of holders) {
    const list = holder?.contextInfo?.mentionedJid;
    if (Array.isArray(list)) {
      for (const jid of list) {
        if (typeof jid === "string" && jid.trim()) {
          result.add(jid.trim());
        }
      }
    }
  }
  return Array.from(result);
}

function normalizeWAMessage(msg: WAMessage): CachedWaMessage | null {
  const rawRemoteJid = msg.key?.remoteJid;
  if (
    !rawRemoteJid ||
    rawRemoteJid === "status@broadcast" ||
    rawRemoteJid.endsWith("@newsletter")
  ) {
    return null;
  }

  const keyExt = msg.key as {
    remoteJidAlt?: string;
    remoteJidPn?: string;
    participantAlt?: string;
    participantPn?: string;
  };
  if (keyExt.remoteJidAlt) {
    linkAliases(rawRemoteJid, keyExt.remoteJidAlt);
  }
  if (keyExt.remoteJidPn) {
    identity.registerKind(keyExt.remoteJidPn, "pn");
    linkAliases(rawRemoteJid, keyExt.remoteJidPn);
  }

  const canonicalRemoteJid = identity.resolveCanonicalJid(rawRemoteJid);

  const rawText = extractMessageText(
    msg.message as Record<string, unknown> | undefined,
  );
  if (!rawText.trim()) return null;

  const isGroup = isGroupJid(canonicalRemoteJid);
  const fromMe = Boolean(msg.key.fromMe);
  const participant = msg.key.participant ?? undefined;
  const participantAlt = keyExt.participantAlt;
  const participantPn = keyExt.participantPn;
  if (participant && participantAlt) {
    linkAliases(participant, participantAlt);
  }
  if (participant && participantPn) {
    identity.registerKind(participantPn, "pn");
    linkAliases(participant, participantPn);
  }

  const pushName =
    msg.pushName?.trim() ||
    ((msg as { verifiedBizName?: string }).verifiedBizName?.trim() ?? "") ||
    undefined;
  const bracketPrefixMatch = /^\[([^\]\n]{1,24})\][:：]\s*/.exec(rawText.trim());
  const inferredName =
    pushName ||
    (bracketPrefixMatch && !isPureNumericName(bracketPrefixMatch[1]!)
      ? bracketPrefixMatch[1]!.trim()
      : undefined);

  if (!fromMe && inferredName) {
    if (isGroup && participant) {
      upsertContactName(participant, inferredName, "normal");
      if (participantAlt) upsertContactName(participantAlt, inferredName, "normal");
      if (participantPn) upsertContactName(participantPn, inferredName, "normal");
    } else if (!isGroup) {
      upsertContactName(canonicalRemoteJid, inferredName, "normal");
      if (rawRemoteJid !== canonicalRemoteJid) {
        upsertContactName(rawRemoteJid, inferredName, "normal");
      }
    }
  }

  if (!isGroup) {
    upsertKnownChat(canonicalRemoteJid, fromMe ? undefined : inferredName);
  } else {
    upsertKnownChat(canonicalRemoteJid);
  }

  const timestampMs = parseTimestampMs(msg.messageTimestamp);
  const occurredAt = new Date(timestampMs).toISOString();
  const chatName = knownChats.get(canonicalRemoteJid)?.name ?? canonicalRemoteJid;

  const selfName = getSelfInfo().name;
  const resolvedPhoneFallback = (() => {
    const bare = participant
      ? extractBareId(participant)
      : extractBareId(canonicalRemoteJid);
    for (const p of identity.getConnectedBareIds(bare)) {
      const formatted = formatPhoneFallback(p);
      if (formatted) return formatted;
    }
    return bare ? formatPhoneFallback(bare) : null;
  })();

  const senderName = fromMe
    ? selfName ? `${selfName}(我)` : "我"
    : (participant ? resolveDisplayName(participant) : null) ||
      inferredName ||
      (!isGroup ? resolveDisplayName(canonicalRemoteJid) : null) ||
      resolvedPhoneFallback ||
      (participant ? extractBareId(participant) : undefined) ||
      chatName;

  const author = isGroup ? `${chatName} · ${senderName}` : senderName;
  const messageId = msg.key.id ?? String(timestampMs);
  const mentionedJids = extractMentionedJids(
    msg.message as Record<string, unknown> | undefined,
  );
  const selfIds = getSelfMentionIds();
  const mentionsMe = mentionedJids.some((jid) => {
    const bare = extractBareId(jid);
    return selfIds.has(jid) || (bare ? selfIds.has(bare) : false);
  });

  const resolvedText = resolveMentionsInText(rawText);
  const finalBody = mentionsMe ? `[@我] ${resolvedText}` : resolvedText;

  const event: NormalizedExternalEvent = {
    externalId: `wa:${canonicalRemoteJid}:${messageId}`,
    scopeExternalId: canonicalRemoteJid,
    eventType: "message",
    author,
    title: isGroup ? chatName : undefined,
    body: finalBody.slice(0, 2000),
    occurredAt,
    meta: {
      jid: canonicalRemoteJid,
      ...(rawRemoteJid !== canonicalRemoteJid ? { rawJid: rawRemoteJid } : {}),
      messageId,
      fromMe,
      timestampMs,
      participant: participant ?? null,
      ...(mentionedJids.length > 0 ? { mentionedJids } : {}),
      ...(mentionsMe ? { mentionsMe: true } : {}),
    },
  };

  return {
    canonicalJid: canonicalRemoteJid,
    messageId,
    event,
    timestampMs,
    key: {
      remoteJid: rawRemoteJid,
      id: messageId,
      fromMe,
      ...(participant ? { participant } : {}),
    },
  };
}

function recordCachedMessage(item: CachedWaMessage): void {
  const jid = item.canonicalJid;
  let list = recentHistoryByJid.get(jid);
  if (!list) {
    if (recentHistoryByJid.size >= MAX_CACHED_CHATS) {
      const oldestJid = recentHistoryByJid.keys().next().value;
      if (oldestJid) recentHistoryByJid.delete(oldestJid);
    }
    list = [];
    recentHistoryByJid.set(jid, list);
  } else {
    recentHistoryByJid.delete(jid);
    recentHistoryByJid.set(jid, list);
  }

  if (
    list.some(
      (existing) =>
        existing.event.externalId === item.event.externalId ||
        existing.messageId === item.messageId,
    )
  ) {
    return;
  }

  list.push(item);
  list.sort((a, b) => a.timestampMs - b.timestampMs);
  if (list.length > MAX_MESSAGES_PER_CHAT) {
    list.splice(0, list.length - MAX_MESSAGES_PER_CHAT);
  }
}

function emitHistoryBatches(events: NormalizedExternalEvent[]): void {
  for (let i = 0; i < events.length; i += HISTORY_BATCH_SIZE) {
    emitToParent({
      type: "history_events",
      events: events.slice(i, i + HISTORY_BATCH_SIZE),
    });
  }
}

function notifyHistoryWaiters(jids: Iterable<string>): void {
  for (const jid of jids) {
    const waiters = historyWaiters.get(jid);
    if (!waiters) continue;
    historyWaiters.delete(jid);
    for (const resolve of waiters) {
      resolve();
    }
  }
}

function waitForHistoryUpdate(jid: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (received: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const set = historyWaiters.get(jid);
      set?.delete(onUpdate);
      if (set && set.size === 0) {
        historyWaiters.delete(jid);
      }
      resolve(received);
    };
    const onUpdate = () => done(true);
    const timer = setTimeout(() => done(false), timeoutMs);
    const set = historyWaiters.get(jid) ?? new Set<() => void>();
    set.add(onUpdate);
    historyWaiters.set(jid, set);
  });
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

  loadContactsAndLidMappingsFromDisk(authDir);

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
    syncFullHistory: true,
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
      const selfInfo = getSelfInfo();
      if (selfInfo.phone && selfInfo.lid) {
        linkLidAndPn(selfInfo.lid, selfInfo.phone);
      }
      if (selfInfo.name) {
        if (selfInfo.phone) upsertContactName(selfInfo.phone, selfInfo.name, "high");
        if (selfInfo.lid) upsertContactName(selfInfo.lid, selfInfo.name, "high");
      }

      const displayName = selfInfo.name
        ? selfInfo.phone
          ? `WhatsApp · ${selfInfo.name} (+${selfInfo.phone})`
          : `WhatsApp · ${selfInfo.name}`
        : selfInfo.phone
          ? `WhatsApp · +${selfInfo.phone}`
          : "WhatsApp（已连接）";

      emitToParent({
        type: "status",
        authState: "connected",
        displayName,
        detail: "长连接在线",
        selfInfo,
      });

      // Populate participating groups & their participant contact/LID mappings
      void sock
        .groupFetchAllParticipating()
        .then((groups) => {
          for (const [jid, meta] of Object.entries(groups)) {
            upsertKnownChat(jid, meta.subject);
            for (const participant of meta.participants ?? []) {
              recordContactObject(participant);
            }
          }
          scheduleContactsSync();
        })
        .catch(() => undefined);

      scheduleContactsSync();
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
      recordContactObject(contact);
      if (contact.id) {
        upsertKnownChat(contact.id, contact.name || contact.notify);
      }
    }
  });

  sock.ev.on("contacts.update", (updates) => {
    for (const contact of updates) {
      recordContactObject(contact);
      if (contact.id && (contact.name || contact.notify)) {
        upsertKnownChat(contact.id, contact.name || contact.notify);
      }
    }
  });

  sock.ev.on("lid-mapping.update", (mapping) => {
    if (mapping?.lid && mapping?.pn) {
      linkLidAndPn(mapping.lid, mapping.pn);
    }
  });

  sock.ev.on("groups.update", (updates) => {
    for (const g of updates) {
      if (g.id && g.subject) {
        upsertKnownChat(g.id, g.subject);
      }
    }
  });

  // Ingest phone-pushed history sync (initial link, recent sync, and on-demand pagination)
  sock.ev.on("messaging-history.set", ({ chats, contacts, messages, lidPnMappings }) => {
    for (const mapping of lidPnMappings ?? []) {
      if (mapping?.lid && mapping?.pn) {
        linkLidAndPn(mapping.lid, mapping.pn);
      }
    }
    for (const contact of contacts ?? []) {
      recordContactObject(contact);
      if (contact.id) {
        upsertKnownChat(contact.id, contact.name || contact.notify);
      }
    }
    for (const chat of chats ?? []) {
      if (chat.id) {
        upsertKnownChat(chat.id, chat.name);
      }
    }

    // Pass 1: harvest pushNames from all messages in the batch first so mentions resolve immediately
    for (const msg of messages ?? []) {
      const pushName = msg.pushName?.trim();
      if (!pushName || msg.key?.fromMe) continue;
      const remoteJid = msg.key?.remoteJid;
      const participant = msg.key?.participant;
      if (remoteJid?.endsWith("@g.us") && participant) {
        upsertContactName(participant, pushName, "normal");
      } else if (remoteJid && !remoteJid.endsWith("@g.us")) {
        upsertContactName(remoteJid, pushName, "normal");
      }
    }

    const normalizedEvents: NormalizedExternalEvent[] = [];
    const touchedJids = new Set<string>();

    for (const msg of messages ?? []) {
      const normalized = normalizeWAMessage(msg);
      if (!normalized) continue;
      recordCachedMessage(normalized);
      normalizedEvents.push(normalized.event);
      touchedJids.add(normalized.canonicalJid);
    }

    if (normalizedEvents.length > 0) {
      emitHistoryBatches(normalizedEvents);
    }
    if (touchedJids.size > 0) {
      notifyHistoryWaiters(touchedJids);
    }
  });

  sock.ev.on("messages.upsert", ({ messages, type }) => {
    const historyEvents: NormalizedExternalEvent[] = [];
    for (const msg of messages) {
      const normalized = normalizeWAMessage(msg);
      if (!normalized) continue;
      recordCachedMessage(normalized);

      if (type === "notify" && !msg.key.fromMe) {
        emitToParent({ type: "incoming_event", event: normalized.event });
      } else {
        historyEvents.push(normalized.event);
      }
    }

    if (historyEvents.length > 0) {
      emitHistoryBatches(historyEvents);
    }
  });
}

async function handleRpc(
  reqId: string,
  method:
    | "list_chats"
    | "send_message"
    | "get_recent_messages"
    | "fetch_older_history"
    | "logout",
  params: Record<string, unknown> = {},
): Promise<void> {
  try {
    if (method === "list_chats") {
      if (socket && isConnected) {
        const groups = await socket.groupFetchAllParticipating().catch(() => ({}));
        for (const [jid, meta] of Object.entries(groups)) {
          upsertKnownChat(jid, meta.subject);
          for (const participant of meta.participants ?? []) {
            recordContactObject(participant);
          }
        }
      }
      emitToParent({
        type: "rpc_response",
        reqId,
        ok: true,
        data: identity.dedupeChats(knownChats.values(), resolveDisplayName),
      });
      return;
    }

    if (method === "get_recent_messages") {
      const rawJids = Array.isArray(params.jids)
        ? params.jids.filter((j): j is string => typeof j === "string" && j.length > 0)
        : typeof params.jid === "string" && params.jid.trim().length > 0
          ? [params.jid.trim()]
          : [];
      const limit =
        typeof params.limit === "number" && Number.isFinite(params.limit)
          ? Math.max(1, Math.min(200, Math.floor(params.limit)))
          : 50;

      const collectedByKey = new Map<string, CachedWaMessage>();
      const anchors: Record<
        string,
        { hasAnchor: boolean; cachedCount: number; oldestTimestampMs: number | null }
      > = {};

      const fetchAll = rawJids.includes("*") || params.all === true;
      const targetJids = fetchAll
        ? Array.from(recentHistoryByJid.keys()).filter(
            (jid) => jid !== "status@broadcast" && !jid.endsWith("@broadcast"),
          )
        : rawJids;

      for (const rawJid of targetJids) {
        const aliasSet = identity.getAliasJids(rawJid);
        const mergedForJid: CachedWaMessage[] = [];
        const seenMsgIds = new Set<string>();
        for (const candidateJid of aliasSet) {
          for (const item of recentHistoryByJid.get(candidateJid) ?? []) {
            if (seenMsgIds.has(item.messageId)) continue;
            seenMsgIds.add(item.messageId);
            mergedForJid.push(item);
            collectedByKey.set(`${item.canonicalJid}:${item.messageId}`, item);
          }
        }
        mergedForJid.sort((a, b) => a.timestampMs - b.timestampMs);
        anchors[rawJid] = {
          hasAnchor: mergedForJid.length > 0,
          cachedCount: mergedForJid.length,
          oldestTimestampMs: mergedForJid[0]?.timestampMs ?? null,
        };
      }

      const collected = Array.from(collectedByKey.values());
      collected.sort((a, b) => b.timestampMs - a.timestampMs);
      const sliced = collected.slice(0, limit).reverse();

      emitToParent({
        type: "rpc_response",
        reqId,
        ok: true,
        data: {
          events: sliced.map((item) => ({
            ...item.event,
            body: resolveMentionsInText(item.event.body),
          })),
          anchors,
        },
      });
      return;
    }

    if (method === "fetch_older_history") {
      if (!socket || !isConnected) {
        throw new Error("WhatsApp 长连接尚未就绪，请先扫码连接。");
      }
      const rawJid = typeof params.jid === "string" ? params.jid.trim() : "";
      if (!rawJid) {
        throw new Error("请提供目标会话的 JID。");
      }
      const canonicalJid = identity.resolveCanonicalJid(rawJid);
      const count =
        typeof params.count === "number" && Number.isFinite(params.count)
          ? Math.max(1, Math.min(50, Math.floor(params.count)))
          : 30;

      const list = recentHistoryByJid.get(canonicalJid) ?? recentHistoryByJid.get(rawJid) ?? [];
      const oldestCached = list[0];

      let oldestKey: WAMessageKey | null = null;
      let oldestTimestampMs: number | null = null;

      if (oldestCached) {
        oldestKey = oldestCached.key;
        oldestTimestampMs = oldestCached.timestampMs;
      } else if (
        typeof params.oldestMsgId === "string" &&
        params.oldestMsgId.trim() &&
        typeof params.oldestTimestampMs === "number" &&
        Number.isFinite(params.oldestTimestampMs)
      ) {
        oldestKey = {
          remoteJid: rawJid,
          id: params.oldestMsgId.trim(),
          fromMe: Boolean(params.oldestMsgFromMe),
        };
        oldestTimestampMs = params.oldestTimestampMs;
      }

      if (!oldestKey || oldestTimestampMs === null) {
        emitToParent({
          type: "rpc_response",
          reqId,
          ok: true,
          data: {
            requested: false,
            received: false,
            events: [],
            note: "当前会话还没有任何消息锚点，无法向手机发起按需翻页。请重新扫码以触发手机同步近期历史消息，或待该会话有 1 条新消息到达后再向前拉取。",
          },
        });
        return;
      }

      const beforeCount = list.length;
      const waitPromise = waitForHistoryUpdate(canonicalJid, 5000);
      await socket.fetchMessageHistory(count, oldestKey, oldestTimestampMs);
      const received = await waitPromise;
      const updatedList =
        recentHistoryByJid.get(canonicalJid) ?? recentHistoryByJid.get(rawJid) ?? [];

      emitToParent({
        type: "rpc_response",
        reqId,
        ok: true,
        data: {
          requested: true,
          received,
          addedCount: Math.max(0, updatedList.length - beforeCount),
          events: updatedList.slice(-Math.max(count, 50)).map((item) => ({
            ...item.event,
            body: resolveMentionsInText(item.event.body),
          })),
        },
      });
      return;
    }

    if (method === "send_message") {
      if (!socket || !isConnected) {
        throw new Error("WhatsApp 长连接尚未就绪，请先扫码连接。");
      }
      const rawJid = typeof params.jid === "string" ? params.jid.trim() : "";
      const text = typeof params.text === "string" ? params.text.trim() : "";
      if (!rawJid || !text) {
        throw new Error("发送 WhatsApp 消息需要指定目标 JID 与消息正文。");
      }
      if (text.length > 4000) {
        throw new Error("单条 WhatsApp 消息不能超过 4000 字符。");
      }
      const targetJid = identity.resolveCanonicalJid(rawJid);
      const sent = await socket.sendMessage(targetJid, { text });
      emitToParent({
        type: "rpc_response",
        reqId,
        ok: true,
        data: {
          jid: targetJid,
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
      if (contactsFlushTimer) {
        clearTimeout(contactsFlushTimer);
        contactsFlushTimer = null;
        persistContactsCache();
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      socket?.end(undefined);
      process.exit(0);
  }
});

emitToParent({ type: "ready" });
