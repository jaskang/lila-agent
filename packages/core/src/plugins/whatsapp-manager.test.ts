import {
  createDefaultConnectorRegistry,
  WHATSAPP_ACCOUNT as accountId,
  type WhatsAppMessage,
} from "@lila/plugins";
import type { ServerEvent } from "@lila/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemorySecretStore } from "../secrets/secret-store.js";
import { openCoreDatabase } from "../storage/db.js";
import { PluginRepository } from "../storage/plugins.js";
import { SpaceRepository } from "../storage/spaces.js";
import { TaskRepository } from "../storage/tasks.js";
import { PluginHost } from "./plugin-host.js";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
  vi.restoreAllMocks();
});

function message(pk: number, chat = "1@g.us", text = "urgent project"): WhatsAppMessage {
  return {
    message_id: pk,
    stanza_id: "s" + pk,
    chat_id: chat,
    chat_name: "Chat " + chat,
    chat_type: "group",
    timestamp: new Date(1700000000000 + pk * 1000).toISOString(),
    is_from_me: false,
    sender_name: "Alice",
    message_type: "text",
    text,
    mentions_me: false,
    is_reply_to_me: false,
  };
}

function harness() {
  const db = openCoreDatabase(":memory:");
  const plugins = new PluginRepository(db);
  const spaces = new SpaceRepository(db);
  const connectors = createDefaultConnectorRegistry();
  const client = connectors.whatsapp;
  const events: ServerEvent[] = [];
  const rows: WhatsAppMessage[] = [message(1), message(2, "2@g.us"), message(3)];
  const page = vi.spyOn(client, "page").mockImplementation(async (after) => {
    const all = rows.filter((m) => m.message_id > after);
    const messages = all.slice(0, 2);
    return {
      messages,
      next_after_message_id: messages.at(-1)?.message_id,
      has_more: all.length > messages.length,
    };
  });
  vi.spyOn(client, "chats").mockImplementation(async () =>
    Array.from(new Set(rows.map((m) => m.chat_id)), (externalId) => ({
      externalId,
      name: externalId,
      scopeType: "group",
      meta: { unreadCount: 0, archived: false },
    })),
  );
  vi.spyOn(client, "status").mockResolvedValue({
    chats: { total_sessions: 2 },
    messages: { total_messages: 3 },
  });
  const host = new PluginHost({
    connectors,
    plugins,
    spaces,
    tasks: new TaskRepository(db),
    secrets: new InMemorySecretStore(),
    emitEvent: (e) => events.push(e),
  });
  cleanup.push(async () => {
    await host.whatsapp.stop();
    db.close();
  });
  const a = spaces.create({ name: "A" }).id;
  const b = spaces.create({ name: "B" }).id;
  function bind(spaceId: string, jid: string, keywords: string[] = []) {
    return plugins.bindScope({
      spaceId,
      accountId,
      scopeName: jid,
      scopeExternalId: jid,
      scopeType: jid === "*" ? "all" : "group",
      urgentRules: { keywords },
    });
  }
  return { db, plugins, spaces, connectors, host, client, page, events, rows, a, b, bind };
}
describe("wa-mcp global read-only source", () => {
  it("registers only read actions, permits cross-chat calls in an enabled space and rejects disabled spaces", async () => {
    const { host, a, b, client, bind, connectors } = harness();
    await host.whatsapp.connect();
    await host.whatsapp.sync();
    bind(a, "1@g.us");
    const actions = connectors.get("whatsapp")!.actions;
    expect(actions).toHaveLength(7);
    expect(actions.every((a) => a.riskLevel === "read")).toBe(true);
    const call = vi.spyOn(client, "call").mockResolvedValue({ messages: [] });
    const query = {
      spaceId: a,
      botId: "lead",
      connectorId: "whatsapp",
      actionName: "get_messages",
      input: { chat_id: "2@g.us" },
    };
    await host.invokeAction(query);
    expect(call).toHaveBeenCalledWith("get_messages", query.input);
    await expect(host.invokeAction({ ...query, spaceId: b })).rejects.toThrow("未绑定");
    await expect(host.invokeAction({ ...query, actionName: "send_message" })).rejects.toThrow(
      "不支持",
    );
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("stores one copy across spaces with independent digests, exact rules and wildcard backfill", async () => {
    const { host, db, plugins, spaces, a, b, bind, rows, events } = harness();
    await host.whatsapp.connect();
    await host.whatsapp.sync();
    bind(a, "1@g.us", ["urgent"]);
    bind(b, "*", ["urgent"]);
    bind(b, "1@g.us", ["different"]);
    expect(plugins.listEvents(a)).toHaveLength(2);
    expect(plugins.listEvents(b)).toHaveLength(3);
    expect(plugins.searchEvents(a, "project")).toHaveLength(2);
    expect(plugins.listEvents(a, { onlyUrgent: true })).toHaveLength(0);
    rows.push(message(4), { ...message(5), is_from_me: true }, { ...message(6), stanza_id: "s4" });
    await Promise.all([host.syncSpace(a), host.syncSpace(b)]);
    expect(db.prepare("SELECT count(*) AS n FROM whatsapp_messages").get()?.n).toBe(5);
    expect(plugins.listEvents(a, { onlyUrgent: true })).toHaveLength(1);
    expect(plugins.listEvents(b, { onlyUrgent: true })).toHaveLength(0);
    expect(events.filter((e) => e.type === "message.created")).toHaveLength(1);
    expect(plugins.getEventStatsBySpace(a)[0]?.count).toBe(4);
    expect(plugins.countUndigested(b)).toBe(5);
    plugins.markEventsDigested(plugins.listEvents(a).map((e) => e.id));
    expect(plugins.countUndigested(a)).toBe(0);
    expect(plugins.countUndigested(b)).toBe(5);
    expect(spaces.listScopes(a)).toHaveLength(1);
    await host.deleteAccount(accountId);
    expect(plugins.listEvents(b)).toHaveLength(0);
    expect(db.prepare("SELECT count(*) AS n FROM external_events_fts").get()?.n).toBe(0);
  });

  it("commits each page atomically, retries failures, and resumes after restart", async () => {
    const { db, plugins, host, page, rows } = harness();
    await host.whatsapp.connect();
    await host.whatsapp.sync();
    expect(plugins.whatsappCursor(accountId).after).toBe(3);
    rows.push(message(4));
    db.exec(
      "CREATE TRIGGER fail_wa BEFORE UPDATE ON whatsapp_sync BEGIN SELECT RAISE(ABORT,'blocked'); END;",
    );
    await expect(host.whatsapp.sync()).rejects.toThrow("blocked");
    expect(plugins.whatsappCursor(accountId).after).toBe(3);
    expect(db.prepare("SELECT count(*) AS n FROM whatsapp_messages").get()?.n).toBe(3);
    db.exec("DROP TRIGGER fail_wa");
    await host.whatsapp.stop();
    host.whatsapp.start();
    await host.whatsapp.sync();
    expect(page).toHaveBeenLastCalledWith(2);
    expect(plugins.whatsappCursor(accountId).after).toBe(4);
    expect(plugins.getAccount(accountId)?.authState).toBe("connected");
  });

  it("removes a hidden non-anchor chat from the feed and FTS without dropping visible chats", async () => {
    const { plugins, host, rows, a, bind, events } = harness();
    await host.whatsapp.connect();
    await host.whatsapp.sync();
    bind(a, "*");
    rows.splice(1, 1);
    await host.whatsapp.sync();
    expect(plugins.searchEvents(a, "project")).toHaveLength(2);
    expect(plugins.cachedWhatsAppChats(accountId)).toEqual(["1@g.us"]);
    expect(events.at(-1)).toMatchObject({ type: "space.feed.updated", spaceId: a });
  });

  it("checks chats omitted by the 100-chat list limit before removing them", async () => {
    const { host, client, plugins, a, bind } = harness();
    await host.whatsapp.connect();
    await host.whatsapp.sync();
    bind(a, "*");
    vi.mocked(client.chats).mockResolvedValue(
      Array.from({ length: 100 }, (_, i) => ({
        externalId: i + 10 + "@g.us",
        name: "Chat",
        scopeType: "group",
        meta: { unreadCount: 0, archived: false },
      })),
    );
    const verify = vi
      .spyOn(client, "isChatAccessible")
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    await host.whatsapp.sync();
    expect(plugins.listEvents(a)).toHaveLength(3);
    await host.whatsapp.sync();
    expect(verify.mock.calls).toEqual([["1@g.us"], ["2@g.us"]]);
    expect(plugins.cachedWhatsAppChats(accountId)).toEqual(["1@g.us"]);
  });

  it("uses message IDs only as fallback and namespaces stanza IDs by chat", async () => {
    const { host, rows, a, bind, plugins } = harness();
    rows.push(
      { ...message(4), stanza_id: undefined },
      { ...message(5), stanza_id: undefined },
      { ...message(6, "2@g.us"), stanza_id: "s1" },
    );
    await host.whatsapp.connect();
    await host.whatsapp.sync();
    bind(a, "*");
    expect(plugins.listEvents(a)).toHaveLength(6);
    await host.whatsapp.sync();
    expect(plugins.listEvents(a)).toHaveLength(6);
  });

  it("recovers from a reset source without replaying historical alerts", async () => {
    const { plugins, host, rows, a, bind } = harness();
    await host.whatsapp.connect();
    await host.whatsapp.sync();
    bind(a, "*", ["urgent"]);
    rows.splice(0, rows.length, { ...message(1), stanza_id: "replaced" });
    await host.whatsapp.sync();
    expect(plugins.listEvents(a).map((e) => e.externalId)).toEqual(["wa:1@g.us:replaced"]);
    expect(plugins.listEvents(a, { onlyUrgent: true })).toHaveLength(0);
  });

  it("does not advance or reconnect after removal during an in-flight poll", async () => {
    const { plugins, host, page } = harness();
    await host.whatsapp.connect();
    await host.whatsapp.sync();
    type Page = Awaited<ReturnType<typeof page>>;
    let resolvePage!: (page: Page) => void;
    const pending = new Promise<Page>((resolve) => {
      resolvePage = resolve;
    });
    page.mockReturnValueOnce(pending);
    const poll = host.whatsapp.sync();
    const remove = host.deleteAccount(accountId);
    resolvePage({ messages: [message(3), message(4)], has_more: false, next_after_message_id: 4 });
    await Promise.all([poll, remove]);
    expect(plugins.getAccount(accountId)).toBeNull();
    expect(plugins.whatsappCursor(accountId).after).toBe(0);
  });
});
