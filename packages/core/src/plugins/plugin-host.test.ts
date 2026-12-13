import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConnectorRegistry } from "@lila/plugins";
import type { ConnectorDefinition, ServerEvent } from "@lila/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { ModelGateway } from "../model/gateway.js";
import { ScheduleService } from "../schedules/schedule-service.js";
import { InMemorySecretStore } from "../secrets/secret-store.js";
import { openCoreDatabase } from "../storage/db.js";
import { PluginRepository } from "../storage/plugins.js";
import { SpaceRepository } from "../storage/spaces.js";
import { TaskRepository } from "../storage/tasks.js";
import { PluginHost } from "./plugin-host.js";

describe("M3 PluginHost, EventRouter, action approval gate, and ScheduleService digest", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it("deduplicates polled events, triggers urgent alerts, enforces idempotent write approval, and generates topic-grouped digests", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lila-m3-"));
    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const spaces = new SpaceRepository(db);
    const tasks = new TaskRepository(db);
    const plugins = new PluginRepository(db);
    const secrets = new InMemorySecretStore();
    const gateway = new ModelGateway(secrets);
    const events: ServerEvent[] = [];

    cleanups.push(() => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    const sentPayloads: Array<{ to: string; body: string }> = [];
    const mockEmailConnector: ConnectorDefinition = {
      id: "email",
      displayName: "Email 邮箱",
      description: "Test email connector",
      authMode: "credentials",
      ingestMode: "poll",
      auth: {
        async startAuth(params) {
          return {
            displayName: `Email · ${String(params.user)}`,
            secret: { user: String(params.user), pass: String(params.pass) },
          };
        },
        async testConnection() {
          return { ok: true };
        },
      },
      async listScopes() {
        return [{ externalId: "INBOX", name: "INBOX", scopeType: "folder" }];
      },
      ingest: {
        async poll({ scopes }) {
          return {
            events: [
              {
                externalId: "email:INBOX:uid:101",
                scopeExternalId: "INBOX",
                eventType: "email",
                author: "陈总",
                title: "商城上线紧急确认",
                body: "请确认今天下午 4 点前能修复登录并发刷新问题。",
                occurredAt: "2026-12-08T09:00:00.000Z",
              },
              {
                externalId: "email:INBOX:uid:102",
                scopeExternalId: "INBOX",
                eventType: "email",
                author: "林楠",
                title: "周报指标口径更新",
                body: "复购率口径已剔除内部测试订单。",
                occurredAt: "2026-12-08T09:10:00.000Z",
              },
            ],
            nextCursors: Object.fromEntries(scopes.map((s) => [s.id, "102"])),
          };
        },
      },
      actions: [
        {
          name: "send_email",
          description: "发送外部邮件",
          riskLevel: "external_send",
          inputSchema: z.object({
            to: z.string(),
            body: z.string(),
          }),
          async formatPreview(input) {
            const parsed = input as { to: string; body: string };
            return {
              summary: `发送邮件给 ${parsed.to}`,
              fields: [
                { label: "收件人", value: parsed.to },
                { label: "正文", value: parsed.body, editable: true, fieldKey: "body" },
              ],
              warning: "外发邮件不可撤回",
            };
          },
          async execute(input) {
            const parsed = input as { to: string; body: string };
            sentPayloads.push(parsed);
            return { sent: true };
          },
        },
      ],
    };

    const registry = new ConnectorRegistry();
    registry.register(mockEmailConnector);

    const pluginHost = new PluginHost({
      connectors: registry,
      plugins,
      spaces,
      tasks,
      secrets,
      emitEvent: (ev) => events.push(ev),
    });

    const scheduleService = new ScheduleService({
      spaces,
      plugins,
      pluginHost,
      gateway,
      emitEvent: (ev) => events.push(ev),
      enableCronTimers: false,
    });

    const space = spaces.create({ name: "工作", templateId: "work-default" });
    const leadBot = spaces.ensureLeadBot(space.id);
    const mallTopic = spaces.upsertTopic({
      spaceId: space.id,
      name: "商城改版",
      color: "#f59e0b",
    });

    await expect(scheduleService.runDigestNow(space.id)).rejects.toThrow(/启用外部动态来源/);
    expect(events.some((ev) => ev.type === "message.created")).toBe(false);

    // 1. Auth account & bind scope with urgent author/keyword rules
    const { account } = await pluginHost.startAuth({
      connectorId: "email",
      params: { user: "work@acme.com", pass: "app-pass" },
    });
    const remoteScopes = await pluginHost.listAccountScopes(account.id);
    expect(remoteScopes.scopes).toHaveLength(1);

    plugins.bindScope({
      spaceId: space.id,
      accountId: account.id,
      scopeExternalId: "INBOX",
      scopeName: "INBOX",
      scopeType: "folder",
      topicId: mallTopic.id,
      urgentRules: { authors: ["陈总"], keywords: ["紧急"] },
    });

    // 2. Poll twice: first ingests 2 events (1 urgent alert); second is 100% deduplicated
    const firstSync = await pluginHost.syncSpace(space.id);
    expect(firstSync.checkedAccounts).toBe(1);
    expect(firstSync.ingestedCount).toBe(2);
    expect(firstSync.urgentCount).toBe(1);

    const secondSync = await pluginHost.syncSpace(space.id);
    expect(secondSync.ingestedCount).toBe(0);
    expect(plugins.listEvents(space.id)).toHaveLength(2);

    // 3. Chinese FTS5 search over external_events_fts works accurately
    const ftsHits = plugins.searchEvents(space.id, "复购率");
    expect(ftsHits).toHaveLength(1);
    expect(ftsHits[0]?.author).toBe("林楠");

    // 4. Write action is 100% intercepted into PendingItem, supports edited approval, and executes strictly once
    const proposal = await pluginHost.invokeAction({
      spaceId: space.id,
      botId: leadBot.id,
      connectorId: "email",
      actionName: "send_email",
      input: { to: "chen@acme.com", body: "原草稿" },
    });
    expect(proposal.executed).toBe(false);
    expect(proposal.pendingItem).toBeDefined();
    expect(sentPayloads).toHaveLength(0);

    await pluginHost.resolveConnectorPending(
      proposal.pendingItem!.id,
      "edited_approved",
      { draft: "陈总好，今天 15:30 前完成修复上线。" },
    );
    expect(sentPayloads).toEqual([
      { to: "chen@acme.com", body: "陈总好，今天 15:30 前完成修复上线。" },
    ]);

    expect(spaces.listRecentPendingItems(space.id)[0]?.preview.fields).toContainEqual(
      expect.objectContaining({ fieldKey: "body", value: sentPayloads[0]!.body }),
    );

    // Duplicate approve MUST be rejected and NEVER resend
    await expect(
      pluginHost.resolveConnectorPending(proposal.pendingItem!.id, "approved"),
    ).rejects.toThrow(/重复执行/);
    expect(sentPayloads).toHaveLength(1);

    // 5. Digest schedule aggregates undigested events into a structured digest message and marks them digested
    const digestRes = await scheduleService.runDigestNow(space.id);
    expect(digestRes.eventCount).toBe(2);
    expect(digestRes.message.kind).toBe("digest");
    expect(plugins.listEvents(space.id, { onlyUndigested: true })).toHaveLength(0);
  });

  it("tracks executing -> succeeded / failed transitions, merges multi-field edits, and never crowds out old pending items", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lila-pending-trust-"));
    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const spaces = new SpaceRepository(db);
    const tasks = new TaskRepository(db);
    const plugins = new PluginRepository(db);
    const secrets = new InMemorySecretStore();
    const events: ServerEvent[] = [];

    cleanups.push(() => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    const createdIssues: Array<{ repo: string; title: string; body: string }> = [];
    let shouldFail = false;
    const mockGitHub: ConnectorDefinition = {
      id: "github",
      displayName: "GitHub",
      description: "Test GitHub connector",
      authMode: "credentials",
      ingestMode: "poll",
      auth: {
        async startAuth() {
          return { displayName: "GitHub · test", secret: { token: "ghp_test" } };
        },
        async testConnection() {
          return { ok: true };
        },
      },
      async listScopes() {
        return [{ externalId: "acme/app", name: "acme/app", scopeType: "repo" }];
      },
      actions: [
        {
          name: "create_issue",
          description: "创建 Issue",
          riskLevel: "write",
          inputSchema: z.object({
            repo: z.string(),
            title: z.string(),
            body: z.string(),
          }),
          async formatPreview(input) {
            const parsed = input as { repo: string; title: string; body: string };
            return {
              summary: `在 ${parsed.repo} 创建 Issue`,
              fields: [
                { label: "目标仓库", value: parsed.repo },
                { label: "标题", value: parsed.title, editable: true, fieldKey: "title" },
                { label: "正文", value: parsed.body, editable: true, fieldKey: "body" },
              ],
            };
          },
          async execute(input) {
            if (shouldFail) {
              throw new Error("GitHub API 502 Bad Gateway");
            }
            const parsed = input as { repo: string; title: string; body: string };
            createdIssues.push(parsed);
            return { number: 123, url: "https://github.com/acme/app/issues/123" };
          },
        },
      ],
    };

    const registry = new ConnectorRegistry();
    registry.register(mockGitHub);

    const pluginHost = new PluginHost({
      connectors: registry,
      plugins,
      spaces,
      tasks,
      secrets,
      emitEvent: (ev) => events.push(ev),
    });

    const space = spaces.create({ name: "信任测试空间" });
    const leadBot = spaces.ensureLeadBot(space.id);
    const { account } = await pluginHost.startAuth({
      connectorId: "github",
      params: {},
    });
    plugins.bindScope({
      spaceId: space.id,
      accountId: account.id,
      scopeExternalId: "acme/app",
      scopeName: "acme/app",
      scopeType: "repo",
    });

    // 1. Multi-field edits + executing -> succeeded transition with receipt
    const okProposal = await pluginHost.invokeAction({
      spaceId: space.id,
      botId: leadBot.id,
      connectorId: "github",
      actionName: "create_issue",
      input: { repo: "acme/app", title: "原标题", body: "原正文" },
    });
    const okId = okProposal.pendingItem!.id;
    events.length = 0;

    const okRes = await pluginHost.resolveConnectorPending(okId, "edited_approved", {
      edits: { title: "修改后的标题", body: "修改后的正文内容" },
    });
    expect(createdIssues).toEqual([
      { repo: "acme/app", title: "修改后的标题", body: "修改后的正文内容" },
    ]);
    expect(okRes.item.executionResult?.status).toBe("succeeded");
    expect(okRes.item.executionResult?.output).toEqual({
      number: 123,
      url: "https://github.com/acme/app/issues/123",
    });
    const okStatuses = events
      .filter((e) => e.type === "pending.updated" && e.item.id === okId)
      .map((e) => (e.type === "pending.updated" ? e.item.executionResult?.status : null));
    expect(okStatuses).toEqual(["executing", "succeeded"]);

    // 2. Failed external call records failed status + error message (never shows succeeded)
    shouldFail = true;
    const failProposal = await pluginHost.invokeAction({
      spaceId: space.id,
      botId: leadBot.id,
      connectorId: "github",
      actionName: "create_issue",
      input: { repo: "acme/app", title: "会失败的 Issue", body: "正文" },
    });
    const failId = failProposal.pendingItem!.id;
    events.length = 0;

    await expect(
      pluginHost.resolveConnectorPending(failId, "approved"),
    ).rejects.toThrow("GitHub API 502 Bad Gateway");

    const persistedFailed = tasks.getPendingItem(failId);
    expect(persistedFailed?.executionResult?.status).toBe("failed");
    expect(persistedFailed?.executionResult?.error).toContain("502 Bad Gateway");
    const failStatuses = events
      .filter((e) => e.type === "pending.updated" && e.item.id === failId)
      .map((e) => (e.type === "pending.updated" ? e.item.executionResult?.status : null));
    expect(failStatuses).toEqual(["executing", "failed"]);

    // 3. Old unresolved pending items remain visible even after 55 newer resolved items
    const oldPending1 = tasks.createPendingItem({
      spaceId: space.id,
      botId: leadBot.id,
      kind: "action_approval",
      title: "最早待拍板 1",
      preview: { summary: "最早待拍板 1" },
    });
    const oldPending2 = tasks.createPendingItem({
      spaceId: space.id,
      botId: leadBot.id,
      kind: "action_approval",
      title: "最早待拍板 2",
      preview: { summary: "最早待拍板 2" },
    });
    for (let i = 0; i < 55; i++) {
      const p = tasks.createPendingItem({
        spaceId: space.id,
        botId: leadBot.id,
        kind: "action_approval",
        title: `已处理记录 ${i}`,
        preview: { summary: `已处理记录 ${i}` },
      });
      tasks.resolvePendingAtomic(p.id, "rejected");
    }

    const snapshot = spaces.openSnapshot(space.id);
    const unresolvedIds = snapshot!.pendingItems
      .filter((p) => p.status === "pending")
      .map((p) => p.id);
    expect(unresolvedIds).toContain(oldPending1.id);
    expect(unresolvedIds).toContain(oldPending2.id);

    // 4. getMessageWithContext retrieves older messages outside the recent 200 window
    const m1 = spaces.appendMessage({
      spaceId: space.id,
      senderType: "user",
      content: "很早之前的背景消息",
    });
    const m2 = spaces.appendMessage({
      spaceId: space.id,
      senderType: "lead",
      senderBotId: leadBot.id,
      content: "记忆来源的原始回复内容",
    });
    const m3 = spaces.appendMessage({
      spaceId: space.id,
      senderType: "user",
      content: "紧随其后的追问",
    });
    const ctx = spaces.getMessageWithContext(space.id, m2.id, 1);
    expect(ctx?.message.id).toBe(m2.id);
    expect(ctx?.before.map((m) => m.id)).toEqual([m1.id]);
    expect(ctx?.after.map((m) => m.id)).toEqual([m3.id]);
  });
});
