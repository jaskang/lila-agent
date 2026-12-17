import {
  WHATSAPP_ACCOUNT as accountId,
  type WhatsAppClient,
  type WhatsAppMessage,
} from "@lila/plugins";
import type { ExternalEventRecord, NormalizedExternalEvent, ServerEvent } from "@lila/protocol";
import type { PluginRepository } from "../storage/plugins.js";

interface Options {
  client: Pick<WhatsAppClient, "status" | "page" | "close" | "chats" | "isChatAccessible">;
  plugins: PluginRepository;
  emitEvent: (event: ServerEvent) => void;
  refresh: () => void;
  publish: (events: ExternalEventRecord[]) => void;
  urgent: (
    event: NormalizedExternalEvent,
    rules: { authors?: string[]; keywords?: string[] },
  ) => boolean;
}

function sourceId(m: WhatsAppMessage) {
  return "wa:" + m.chat_id + ":" + (m.stanza_id || "pk-" + m.message_id);
}
function normalize(m: WhatsAppMessage): NormalizedExternalEvent {
  const sender = m.is_from_me ? "我" : m.sender_name;
  const body = [m.text, m.media?.title].filter(Boolean).join("\n") || "[" + m.message_type + "]";
  return {
    externalId: sourceId(m),
    scopeExternalId: m.chat_id,
    eventType: "message",
    author: m.chat_type === "group" || m.is_from_me ? m.chat_name + " · " + sender : sender,
    title: m.chat_name,
    body: (m.mentions_me ? "[@我] " : "") + body,
    occurredAt: m.timestamp ? new Date(m.timestamp).toISOString() : new Date().toISOString(),
    meta: { fromMe: m.is_from_me },
  };
}

// One source cursor for the Mac, independent of the number of spaces and subscriptions.
export class WhatsAppManager {
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<ExternalEventRecord[]>;
  private connecting?: Promise<ReturnType<WhatsAppManager["saveAccount"]>>;
  private generation = 0;
  private visibilityIndex = 0;
  private enabled = false;
  private background = false;
  constructor(private readonly options: Options) {}

  start() {
    this.background = true;
    if (this.options.plugins.getAccount(accountId)) {
      this.enabled = true;
      this.schedule();
      void this.sync().catch(() => undefined);
    }
  }

  private schedule() {
    if (!this.background || this.timer) return;
    this.timer = setInterval(() => void this.sync().catch(() => undefined), 10_000);
    this.timer.unref();
  }

  private saveAccount(state: "connected" | "error", meta: Record<string, unknown>) {
    const plugins = this.options.plugins;
    const previous = plugins.getAccount(accountId);
    plugins.upsertAccount({
      id: accountId,
      connectorId: "whatsapp",
      displayName: "WhatsApp · 本机只读",
      authState: state,
      meta: { ...previous?.meta, ...meta },
    });
    const accounts = plugins.listAccountViews();
    this.options.emitEvent({ kind: "event", type: "connector.accounts.updated", accounts });
    return { account: accounts.find((a) => a.id === accountId)!, accounts };
  }

  connect() {
    if (!this.connecting)
      this.connecting = this.open().finally(() => {
        this.connecting = undefined;
      });
    return this.connecting;
  }

  private async open() {
    const gen = this.generation;
    try {
      const status = await this.options.client.status();
      if (gen !== this.generation) throw new Error("WhatsApp 连接已取消");
      const result = this.saveAccount("connected", {
        sessions: status.chats.total_sessions,
        messages: status.messages.total_messages,
        error: null,
      });
      this.enabled = true;
      this.schedule();
      void this.sync().catch(() => undefined);
      return result;
    } catch (error) {
      if (!this.enabled) await this.options.client.close();
      throw error;
    }
  }

  async stop() {
    this.enabled = false;
    this.generation++;
    clearInterval(this.timer);
    this.timer = undefined;
    await this.options.client.close();
    await Promise.allSettled([this.running, this.connecting]);
  }

  sync(): Promise<ExternalEventRecord[]> {
    if (!this.enabled) return Promise.resolve([]);
    if (this.running) return this.running;
    const gen = this.generation;
    this.running = this.collect(gen)
      .then((events) => {
        if (
          this.enabled &&
          gen === this.generation &&
          this.options.plugins.getAccount(accountId)?.authState === "error"
        )
          this.saveAccount("connected", { error: null });
        return events;
      })
      .catch((error) => {
        if (
          this.enabled &&
          gen === this.generation &&
          this.options.plugins.getAccount(accountId)?.authState === "connected"
        )
          this.saveAccount("error", {
            error: error instanceof Error ? error.message : String(error),
          });
        throw error;
      })
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  private async checkVisibility(gen: number) {
    const { client, plugins, refresh } = this.options;
    const visible = new Set((await client.chats()).map((c) => c.externalId));
    if (gen !== this.generation) return;
    const absent = plugins.cachedWhatsAppChats(accountId).filter((jid) => !visible.has(jid));
    if (!absent.length) return;
    // list_chats caps results at 100. Verify omitted chats individually, rotating
    // one per poll so a large address book cannot block normal message sync.
    if (visible.size >= 100) {
      const jid = absent[this.visibilityIndex++ % absent.length]!;
      if ((await client.isChatAccessible(jid)) || gen !== this.generation) return;
      plugins.removeWhatsAppChats(accountId, [jid]);
    } else {
      plugins.removeWhatsAppChats(accountId, absent);
    }
    refresh();
  }

  private async collect(gen: number) {
    const { client, plugins, publish, urgent } = this.options;
    let { after, anchor, initialized } = plugins.whatsappCursor(accountId);
    const events: ExternalEventRecord[] = [];
    let reset = false;
    let firstPage = true;
    // Re-read the last row once per poll to detect a replaced database or a revoked chat.
    let verify = Boolean(anchor && after);
    while (gen === this.generation) {
      const page = await client.page(verify ? after - 1 : after);
      if (gen !== this.generation) break;
      if (firstPage && after) {
        await this.checkVisibility(gen);
        if (gen !== this.generation) break;
      }
      firstPage = false;
      const messages = page.messages;
      if (verify) {
        verify = false;
        if (!messages[0] || messages[0].message_id !== after || sourceId(messages[0]) !== anchor) {
          reset = true;
          after = 0;
          anchor = undefined;
          initialized = false;
          continue;
        }
        messages.shift();
      }
      const next = page.next_after_message_id ?? after;
      if ((page.has_more || messages.length > 0) && next <= after)
        throw new Error("wa-mcp 增量游标没有前进");
      if (!reset && initialized && !messages.length && next === after) break;
      const last = messages.at(-1);
      anchor = last?.message_id === next ? sourceId(last) : undefined;
      const inserted = plugins.saveWhatsAppPage(
        accountId,
        messages.map(normalize),
        { after: next, anchor, initialized: initialized || !page.has_more, reset },
        (event, scope) => initialized && !event.meta?.fromMe && urgent(event, scope.urgentRules),
      );
      reset = false;
      if (initialized) {
        publish(inserted);
        events.push(...inserted);
      } else if (!page.has_more || after === 0) this.options.refresh();
      after = next;
      if (!page.has_more) break;
    }
    return events;
  }
}
