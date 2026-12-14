import type { ComposerQuote, QueuedMessageItem, WorkspaceStore } from "./workspace-store";

type Outbox = WorkspaceStore["queuedMessagesBySpace"];

export function loadPreference<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(window.localStorage.getItem(`lila:${key}:v1`) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}

export function savePreference(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(`lila:${key}:v1`, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function pauseQueue(queue: Outbox, spaceId?: string): Outbox {
  const next = { ...queue };
  for (const id of spaceId ? [spaceId] : Object.keys(queue)) {
    if (queue[id]) next[id] = queue[id].map((item) => ({ ...item, paused: true }));
  }
  return next;
}

export function loadQueue(): Outbox {
  const stored = loadPreference<Outbox>("outbox", {});
  const restored: Outbox = {};
  for (const [id, items] of Object.entries(stored)) {
    if (!Array.isArray(items)) continue;
    restored[id] = items
      .filter(
        (q: QueuedMessageItem) =>
          q &&
          typeof q.id === "string" &&
          typeof q.text === "string" &&
          (q.topicId === null || typeof q.topicId === "string") &&
          (!q.quote ||
            (typeof q.quote.label === "string" && typeof q.quote.snippet === "string")) &&
          (!q.attachments ||
            (Array.isArray(q.attachments) &&
              q.attachments.every(
                (att) => att && typeof att.id === "string" && typeof att.name === "string",
              ))),
      )
      .map((q) => ({
        ...q,
        sending: false,
        uncertain: q.sending || q.uncertain,
        paused: true,
        error: q.sending ? "结果未知，请先核对历史消息" : q.error,
      }));
  }
  return restored;
}

export function writeQueue(queue: Outbox) {
  return savePreference("outbox", queue);
}

const DRAFTS_STORAGE_KEY = "lila:drafts-by-space:v1";
const QUOTES_STORAGE_KEY = "lila:quotes-by-space:v1";
const MAX_QUOTED_FULL_TEXT_CHARS = 6000;

export function readStoredDrafts(): Partial<Record<string, string>> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const result: Partial<Record<string, string>> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.length > 0) {
        result[k] = v;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function persistDrafts(drafts: Partial<Record<string, string>>): void {
  if (typeof window === "undefined") return;
  try {
    const compact: Record<string, string> = {};
    for (const [k, v] of Object.entries(drafts)) {
      if (typeof v === "string" && v.length > 0) {
        compact[k] = v;
      }
    }
    window.localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // ignore storage quota errors
  }
}

export function readStoredQuotes(): Partial<Record<string, ComposerQuote | null>> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(QUOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const result: Partial<Record<string, ComposerQuote | null>> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        v &&
        typeof v === "object" &&
        typeof (v as ComposerQuote).label === "string" &&
        typeof (v as ComposerQuote).snippet === "string"
      ) {
        result[k] = v as ComposerQuote;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function persistQuotes(quotes: Partial<Record<string, ComposerQuote | null>>): void {
  if (typeof window === "undefined") return;
  try {
    const compact: Record<string, ComposerQuote> = {};
    for (const [k, v] of Object.entries(quotes)) {
      if (v) compact[k] = v;
    }
    window.localStorage.setItem(QUOTES_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // ignore storage quota errors
  }
}

export function formatQuotedMessageContent(
  quote: ComposerQuote | null | undefined,
  draft: string,
): string {
  const trimmedDraft = draft.trim();
  if (!quote) return trimmedDraft;
  const rawBody = (quote.fullText ?? quote.snippet).trim();
  const body =
    rawBody.length > MAX_QUOTED_FULL_TEXT_CHARS
      ? `${rawBody.slice(0, MAX_QUOTED_FULL_TEXT_CHARS)}…（原文过长，已截取前 ${MAX_QUOTED_FULL_TEXT_CHARS} 字）`
      : rawBody;
  const quotedBlock = body
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  return `> 引用（${quote.label}）：\n${quotedBlock}\n\n${trimmedDraft || "请结合这条引用展开说明"}`;
}
