import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDefaultConnectorRegistry } from "@lila/plugins";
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
});
