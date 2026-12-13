import type { QueuedMessageItem, WorkspaceStore } from "./workspace-store";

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
