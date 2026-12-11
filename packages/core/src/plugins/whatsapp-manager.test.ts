import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createDefaultConnectorRegistry,
  WhatsAppIdentityStore,
} from "@lila/plugins";
import type { ServerEvent } from "@lila/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { InMemorySecretStore } from "../secrets/secret-store.js";
import { openCoreDatabase } from "../storage/db.js";
import { PluginRepository } from "../storage/plugins.js";
import { SpaceRepository } from "../storage/spaces.js";
import { TaskRepository } from "../storage/tasks.js";
import { PluginHost } from "./plugin-host.js";
import { WhatsAppWorkerManager } from "./whatsapp-manager.js";

const MOCK_WORKER_SCRIPT = `
let sentMessages = [];
let crashedOnce = false;
process.on("message", (msg) => {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "ping") {
    process.send({ type: "pong", ts: msg.ts });
    return;
  }
  if (msg.type === "start") {
    process.send({ type: "qr", qrText: "mock-qr-1", qrDataUrl: "data:image/png;base64,MOCKQR" });
    setTimeout(() => {
      process.send({ type: "status", authState: "connected", displayName: "WhatsApp · 测试号", detail: "长连接在线" });
      process.send({
        type: "history_events",
        events: [
          {
            externalId: "wa:client-group@g.us:h0",
            scopeExternalId: "client-group@g.us",
            eventType: "message",
            author: "客户对接群 · 85266530646",
            title: "客户对接群",
            body: "Hi @176231769186415 昨天同步的排期表大家都确认了吗？",
            occurredAt: new Date(Date.now() - 3600_000).toISOString(),
          },
          {
            externalId: "wa:family@s.whatsapp.net:h1",
            scopeExternalId: "family@s.whatsapp.net",
            eventType: "message",
            author: "家人",
            body: "私聊历史记录不应进入工作空间",
            occurredAt: new Date(Date.now() - 7200_000).toISOString(),
          },
        ],
      });
      process.send({
        type: "contacts_updated",
        contactNames: {
          "85266530646": "Chakie",
          "176231769186415": "Jarax",
        },
        selfInfo: {
          name: "Jarax",
          phone: "8619118052206",
          lid: "176231769186415",
        },
      });
      process.send({
        type: "incoming_event",
        event: {
          externalId: "wa:client-group@g.us:m1",
          scopeExternalId: "client-group@g.us",
          eventType: "message",
          author: "客户对接群 · 陈总",
          title: "客户对接群",
          body: "商城登录并发刷新今天下午前能修复吗？",
          occurredAt: new Date().toISOString(),
        }
      });
      // Private chat NOT bound to work space must be dropped silently
      process.send({
        type: "history_events",
        events: [
          {
            externalId: "wa:client-group@g.us:h0",
            scopeExternalId: "client-group@g.us",
            eventType: "message",
            author: "客户对接群 · 85266530646",
            title: "客户对接群",
            body: "Hi @176231769186415 昨天同步的排期表大家都确认了吗？",
            occurredAt: new Date(Date.now() - 3600_000).toISOString(),
          },
          {
            externalId: "wa:family@s.whatsapp.net:h1",
            scopeExternalId: "family@s.whatsapp.net",
            eventType: "message",
            author: "家人",
            body: "私聊历史记录不应进入工作空间",
            occurredAt: new Date(Date.now() - 7200_000).toISOString(),
          },
        ],
      });
      process.send({
        type: "contacts_updated",
        contactNames: {
          "85266530646": "Chakie",
          "176231769186415": "Jarax",
        },
        selfInfo: {
          name: "Jarax",
          phone: "8619118052206",
          lid: "176231769186415",
        },
      });
      process.send({
        type: "incoming_event",
        event: {
          externalId: "wa:family@s.whatsapp.net:m2",
          scopeExternalId: "family@s.whatsapp.net",
          eventType: "message",
          author: "家人",
          body: "晚上回家吃饭",
          occurredAt: new Date().toISOString(),
        }
      });
    }, 30);
    return;
  }
  if (msg.type === "rpc") {
    if (msg.method === "list_chats") {
      process.send({
        type: "rpc_response",
        reqId: msg.reqId,
        ok: true,
        data: [
          { externalId: "client-group@g.us", name: "客户对接群", scopeType: "group" },
          { externalId: "family@s.whatsapp.net", name: "家人", scopeType: "chat" },
        ],
      });
      return;
    }
    if (msg.method === "get_recent_messages") {
      const jids = Array.isArray(msg.params?.jids) ? msg.params.jids : [];
      const all = [
        {
          externalId: "wa:client-group@g.us:h0",
          scopeExternalId: "client-group@g.us",
          eventType: "message",
          author: "客户对接群 · 陈总",
          title: "客户对接群",
          body: "昨天同步的排期表大家都确认了吗？",
          occurredAt: new Date(Date.now() - 3600_000).toISOString(),
        },
      ].filter((e) => jids.includes(e.scopeExternalId));
      process.send({
        type: "rpc_response",
        reqId: msg.reqId,
        ok: true,
        data: {
          events: all,
          anchors: {
            "client-group@g.us": {
              hasAnchor: true,
              cachedCount: all.length,
              oldestTimestampMs: Date.now() - 3600_000,
            },
          },
        },
      });
      return;
    }
    if (msg.method === "fetch_older_history") {
      process.send({
        type: "rpc_response",
        reqId: msg.reqId,
        ok: true,
        data: {
          requested: true,
          received: true,
          addedCount: 1,
          events: [
            {
              externalId: "wa:client-group@g.us:h-older",
              scopeExternalId: "client-group@g.us",
              eventType: "message",
              author: "客户对接群 · 王经理",
              title: "客户对接群",
              body: "上周评审结论：优先保 eShop 2.3 上线",
              occurredAt: new Date(Date.now() - 86400_000).toISOString(),
            },
          ],
        },
      });
      return;
    }
    if (msg.method === "send_message") {
      if (msg.params && msg.params.text === "__CRASH__") {
        process.exit(1);
      }
      sentMessages.push(msg.params);
      process.send({
        type: "rpc_response",
        reqId: msg.reqId,
        ok: true,
        data: { jid: msg.params.jid, messageId: "wa-sent-" + sentMessages.length },
      });
      return;
    }
    if (msg.method === "logout") {
      process.send({ type: "rpc_response", reqId: msg.reqId, ok: true, data: { loggedOut: true } });
      return;
    }
  }
  if (msg.type === "stop") {
    process.exit(0);
  }
});
process.send({ type: "ready" });
`;

describe("M4 WhatsApp isolated worker, scope isolation, send gate, and crash restart", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it("runs WhatsApp in an isolated child process, enforces scope privacy, gates sends, and auto-restarts on crash", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lila-m4-"));
    const mockWorkerPath = join(dir, "mock-wa-worker.mjs");
    writeFileSync(mockWorkerPath, MOCK_WORKER_SCRIPT, "utf8");

    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const spaces = new SpaceRepository(db);
    const tasks = new TaskRepository(db);
    const plugins = new PluginRepository(db);
    const secrets = new InMemorySecretStore();
    const connectors = createDefaultConnectorRegistry();
    const events: ServerEvent[] = [];

    const pluginHost = new PluginHost({
      connectors,
      plugins,
      spaces,
      tasks,
      secrets,
      emitEvent: (ev) => events.push(ev),
    });

    const manager = new WhatsAppWorkerManager({
      dataDir: dir,
      plugins,
      pluginHost,
      secrets,
      emitEvent: (ev) => events.push(ev),
      workerEntryPath: mockWorkerPath,
      heartbeatIntervalMs: 1000,
      heartbeatTimeoutMs: 5000,
      baseRestartDelayMs: 80,
    });

    cleanups.push(async () => {
      await manager.stopAll();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    const workSpace = spaces.create({ name: "工作", templateId: "work-default" });
    const leadBot = spaces.ensureLeadBot(workSpace.id);

    // Pre-create account & bind ONLY client-group@g.us with urgent rule for "陈总"
    const { account } = await manager.connect();
    plugins.bindScope({
      spaceId: workSpace.id,
      accountId: account.id,
      scopeExternalId: "client-group@g.us",
      scopeName: "客户对接群",
      scopeType: "group",
      urgentRules: { authors: ["陈总"] },
    });

    // Wait for QR + connected + history & live stream event ingestion
    for (let i = 0; i < 60; i += 1) {
      const hasConnected = events.some(
        (e) => e.type === "connector.auth_event" && e.eventType === "connected",
      );
      const ingested = plugins.listEvents(workSpace.id);
      if (hasConnected && ingested.length >= 2) break;
      await new Promise((r) => setTimeout(r, 25));
    }

    // 1. Real QR event pushed & connected status received
    expect(
      events.some(
        (e) =>
          e.type === "connector.auth_event" &&
          e.eventType === "qr" &&
          e.payload.qrDataUrl === "data:image/png;base64,MOCKQR",
      ),
    ).toBe(true);

    // 2. Scope privacy: bound group live + history ingested (history stays non-urgent); unbound family chat dropped!
    const storedEvents = plugins.listEvents(workSpace.id);
    expect(storedEvents).toHaveLength(2);
    expect(storedEvents.every((e) => e.externalId.includes("client-group@g.us"))).toBe(true);
    const liveEvent = storedEvents.find((e) => e.externalId.endsWith(":m1"));
    const historyEvent = storedEvents.find((e) => e.externalId.endsWith(":h0"));
    expect(liveEvent?.isUrgent).toBe(true);
    expect(historyEvent?.isUrgent).toBe(false);
    expect(historyEvent?.author).toBe("客户对接群 · Chakie");
    expect(historyEvent?.body).toContain("@Jarax");
    expect(historyEvent?.body).not.toContain("@176231769186415");

    // 3. Read-only history actions: list_recent_messages & fetch_older_history (with scope boundary check)
    const recentRes = await pluginHost.invokeAction({
      spaceId: workSpace.id,
      botId: leadBot.id,
      connectorId: "whatsapp",
      actionName: "list_recent_messages",
      input: { limit: 10 },
    });
    expect(recentRes.executed).toBe(true);
    expect((recentRes.output as { total: number }).total).toBe(2);

    await expect(
      pluginHost.invokeAction({
        spaceId: workSpace.id,
        botId: leadBot.id,
        connectorId: "whatsapp",
        actionName: "list_recent_messages",
        input: { jid: "family@s.whatsapp.net" },
      }),
    ).rejects.toThrow(/越界读取/);

    const olderRes = await pluginHost.invokeAction({
      spaceId: workSpace.id,
      botId: leadBot.id,
      connectorId: "whatsapp",
      actionName: "fetch_older_history",
      input: { jid: "client-group@g.us", count: 20 },
    });
    expect(olderRes.executed).toBe(true);
    expect((olderRes.output as { addedCount: number }).addedCount).toBe(1);
    expect(plugins.listEvents(workSpace.id)).toHaveLength(3);

    // 4. listScopes via IPC returns available chats
    const chats = await pluginHost.listAccountScopes(account.id);
    expect(chats.scopes.map((s) => s.externalId)).toContain("client-group@g.us");

    // 4. send_message is 100% intercepted for approval, executes via worker IPC on approve
    const proposal = await pluginHost.invokeAction({
      spaceId: workSpace.id,
      botId: leadBot.id,
      connectorId: "whatsapp",
      actionName: "send_message",
      input: { jid: "client-group@g.us", text: "陈总好，今天 16:00 前上线。" },
    });
    expect(proposal.executed).toBe(false);
    expect(proposal.pendingItem).toBeDefined();

    const approved = await pluginHost.resolveConnectorPending(
      proposal.pendingItem!.id,
      "approved",
    );
    expect(approved.output).toEqual({
      jid: "client-group@g.us",
      messageId: "wa-sent-1",
    });

    // 5. Sending to unbound personal JID is blocked even after approval
    const unboundProposal = await pluginHost.invokeAction({
      spaceId: workSpace.id,
      botId: leadBot.id,
      connectorId: "whatsapp",
      actionName: "send_message",
      input: { jid: "family@s.whatsapp.net", text: "越界测试" },
    });
    await expect(
      pluginHost.resolveConnectorPending(
        unboundProposal.pendingItem!.id,
        "approved",
      ),
    ).rejects.toThrow(/越界/);

    // 6. Crash isolation: force worker exit(1) and verify automatic restart recovers RPC
    await expect(
      manager.sendMessage(account.id, {
        jid: "client-group@g.us",
        text: "__CRASH__",
      }),
    ).rejects.toThrow();

    let recovered = false;
    for (let i = 0; i < 60; i += 1) {
      await new Promise((r) => setTimeout(r, 30));
      try {
        const res = await manager.listChats(account.id);
        if (res.length > 0) {
          recovered = true;
          break;
        }
      } catch {
        // still restarting
      }
    }
    expect(recovered).toBe(true);
  });

  it("deduplicates same-contact LID and phone chats and consolidates duplicate bound scopes", async () => {
    const identity = new WhatsAppIdentityStore();
    identity.linkLidAndPn("152132808384762@lid", "8618673178776@s.whatsapp.net");
    expect(identity.resolveCanonicalJid("152132808384762@lid")).toBe(
      "8618673178776@s.whatsapp.net",
    );
    expect(identity.buildCanonicalAliasMap()).toEqual({
      "152132808384762@lid": "8618673178776@s.whatsapp.net",
    });

    const deduped = identity.dedupeChats(
      [
        { externalId: "152132808384762@lid", name: "李良知", scopeType: "chat" },
        {
          externalId: "8618673178776@s.whatsapp.net",
          name: "8618673178776",
          scopeType: "chat",
        },
        { externalId: "client-group@g.us", name: "项目群", scopeType: "group" },
      ],
      (jid) => (jid.includes("8618673178776") ? "李良知" : null),
    );
    expect(deduped).toHaveLength(2);
    expect(deduped.find((c) => c.scopeType === "chat")).toMatchObject({
      externalId: "8618673178776@s.whatsapp.net",
      name: "李良知",
      meta: { isGroup: false, aliasJids: ["152132808384762@lid"] },
    });

    // Verify Core consolidates both duplicate scopes & lone LID scope on contacts_updated
    const dir = mkdtempSync(join(tmpdir(), "lila-m4-dedupe-"));
    const aliasWorkerPath = join(dir, "mock-alias-worker.mjs");
    writeFileSync(
      aliasWorkerPath,
      `
      process.on("message", (msg) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "ping") {
          process.send({ type: "pong", ts: msg.ts });
          return;
        }
        if (msg.type === "start") {
          setTimeout(() => {
            process.send({ type: "status", authState: "connected", displayName: "WhatsApp · 测试号" });
            process.send({
              type: "contacts_updated",
              contactNames: {
                "8618673178776": "李良知",
                "152132808384762": "李良知",
                "8613800138000": "李超伟",
                "111163014643803": "李超伟",
              },
              canonicalAliases: {
                "152132808384762@lid": "8618673178776@s.whatsapp.net",
                "111163014643803@lid": "8613800138000@s.whatsapp.net",
              },
            });
          }, 20);
          return;
        }
        if (msg.type === "rpc" && msg.method === "send_message") {
          process.send({
            type: "rpc_response",
            reqId: msg.reqId,
            ok: true,
            data: { jid: msg.params.jid, messageId: "sent-canonical-1" },
          });
          return;
        }
        if (msg.type === "stop") process.exit(0);
      });
      process.send({ type: "ready" });
      `,
      "utf8",
    );

    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const spaces = new SpaceRepository(db);
    const tasks = new TaskRepository(db);
    const plugins = new PluginRepository(db);
    const secrets = new InMemorySecretStore();
    const connectors = createDefaultConnectorRegistry();
    const events: ServerEvent[] = [];

    const pluginHost = new PluginHost({
      connectors,
      plugins,
      spaces,
      tasks,
      secrets,
      emitEvent: (ev) => events.push(ev),
    });
    const manager = new WhatsAppWorkerManager({
      dataDir: dir,
      plugins,
      pluginHost,
      secrets,
      emitEvent: (ev) => events.push(ev),
      workerEntryPath: aliasWorkerPath,
      heartbeatIntervalMs: 1000,
      heartbeatTimeoutMs: 5000,
    });
    cleanups.push(async () => {
      await manager.stopAll();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    const workSpace = spaces.create({ name: "工作", templateId: "work-default" });
    const leadBot = spaces.ensureLeadBot(workSpace.id);
    const { account } = await manager.connect();

    // Seed duplicate scopes for 李良知 (both LID and PN) and lone LID scope for 李超伟
    const lidScope = plugins.bindScope({
      spaceId: workSpace.id,
      accountId: account.id,
      scopeExternalId: "152132808384762@lid",
      scopeName: "李良知",
      scopeType: "chat",
      urgentRules: { keywords: ["紧急"] },
    });
    const pnScope = plugins.bindScope({
      spaceId: workSpace.id,
      accountId: account.id,
      scopeExternalId: "8618673178776@s.whatsapp.net",
      scopeName: "8618673178776",
      scopeType: "chat",
    });
    plugins.bindScope({
      spaceId: workSpace.id,
      accountId: account.id,
      scopeExternalId: "111163014643803@lid",
      scopeName: "李超伟",
      scopeType: "chat",
    });

    // Seed events on both scopes, including one duplicate messageId across LID and PN
    plugins.ingestEvents({
      accountId: account.id,
      spaceId: workSpace.id,
      scopeId: lidScope.id,
      topicId: null,
      connectorId: "whatsapp",
      events: [
        {
          externalId: "wa:152132808384762@lid:m-dup",
          scopeExternalId: "152132808384762@lid",
          eventType: "message",
          author: "李良知",
          body: "重复同步的消息",
          occurredAt: "2026-12-11T01:00:00.000Z",
        },
        {
          externalId: "wa:152132808384762@lid:m-only-lid",
          scopeExternalId: "152132808384762@lid",
          eventType: "message",
          author: "李良知",
          body: "只在 LID 上的旧消息",
          occurredAt: "2026-12-11T01:05:00.000Z",
        },
      ],
    });
    plugins.ingestEvents({
      accountId: account.id,
      spaceId: workSpace.id,
      scopeId: pnScope.id,
      topicId: null,
      connectorId: "whatsapp",
      events: [
        {
          externalId: "wa:8618673178776@s.whatsapp.net:m-dup",
          scopeExternalId: "8618673178776@s.whatsapp.net",
          eventType: "message",
          author: "李良知",
          body: "重复同步的消息",
          occurredAt: "2026-12-11T01:00:00.000Z",
        },
      ],
    });

    // Wait for contacts_updated consolidation
    for (let i = 0; i < 40; i += 1) {
      if (plugins.listBoundScopesForSpace(workSpace.id).length === 2) break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const boundAfter = plugins.listBoundScopesForSpace(workSpace.id);
    expect(boundAfter).toHaveLength(2);
    const liLiangzhi = boundAfter.find(
      (s) => s.externalId === "8618673178776@s.whatsapp.net",
    );
    const liChaowei = boundAfter.find(
      (s) => s.externalId === "8613800138000@s.whatsapp.net",
    );
    expect(liLiangzhi).toMatchObject({
      name: "李良知",
      urgentRules: { keywords: ["紧急"] },
    });
    expect(liChaowei).toMatchObject({ name: "李超伟" });
    expect(events.some((e) => e.type === "scope.removed" && e.scopeId === lidScope.id)).toBe(true);

    // Migrated events remain intact and duplicate messageId was collapsed
    const storedEvents = plugins.listEvents(workSpace.id, { connectorId: "whatsapp" });
    expect(storedEvents).toHaveLength(2);
    expect(storedEvents.every((e) => e.scopeId === pnScope.id)).toBe(true);

    // Sending using a legacy LID still resolves cleanly to canonical PN and succeeds
    const proposal = await pluginHost.invokeAction({
      spaceId: workSpace.id,
      botId: leadBot.id,
      connectorId: "whatsapp",
      actionName: "send_message",
      input: { jid: "152132808384762@lid", text: "你好" },
    });
    expect(proposal.pendingItem?.title).toContain("8618673178776@s.whatsapp.net");
    const approved = await pluginHost.resolveConnectorPending(
      proposal.pendingItem!.id,
      "approved",
    );
    expect(approved.output).toEqual({
      jid: "8618673178776@s.whatsapp.net",
      messageId: "sent-canonical-1",
    });
  });
});
