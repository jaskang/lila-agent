import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConnectorRegistry, whatsappConnector } from "@lila/plugins";
import type { ServerEvent } from "@lila/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { LeadChatService } from "../chat/lead-chat.js";
import { ModelGateway } from "../model/gateway.js";
import { PluginHost } from "../plugins/plugin-host.js";
import { InMemorySecretStore } from "../secrets/secret-store.js";
import { openCoreDatabase } from "../storage/db.js";
import { ModelSettingsRepository } from "../storage/model-settings.js";
import { PluginRepository } from "../storage/plugins.js";
import { SpaceRepository } from "../storage/spaces.js";
import { TaskRepository } from "../storage/tasks.js";
import { ContextEngine } from "./context-engine.js";

describe("M1 ContextEngine: 60+ turns rolling compaction, L3 memory, and FTS5 recall", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  function createHarness() {
    const dir = mkdtempSync(join(tmpdir(), "lila-m1-"));
    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const spaces = new SpaceRepository(db);
    const plugins = new PluginRepository(db);
    const tasks = new TaskRepository(db);
    const modelSettings = new ModelSettingsRepository(db);
    const secrets = new InMemorySecretStore();
    const gateway = new ModelGateway(secrets);
    const events: ServerEvent[] = [];

    modelSettings.ensureDefaults();
    modelSettings.syncGateway(gateway);

    cleanups.push(() => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    return { spaces, plugins, tasks, secrets, gateway, events };
  }

  it("handles 64 interleaved multi-topic turns with rolling compaction, manual memory correction, and archived FTS5 recall", async () => {
    const { spaces, secrets, gateway, events } = createHarness();
    await secrets.set("model:provider:deepseek", "sk-test-key");

    const workSpace = spaces.create({
      name: "工作",
      templateId: "work-default",
    });
    const topicMall = spaces.upsertTopic({
      spaceId: workSpace.id,
      name: "商城改版",
      color: "#f59e0b",
    });
    const topicBi = spaces.upsertTopic({
      spaceId: workSpace.id,
      name: "数据看板",
      color: "#3b82f6",
    });

    let compactionCalls = 0;
    const contextEngine = new ContextEngine({
      spaces,
      gateway,
      emitEvent: (e) => events.push(e),
      compactionTextRunner: async ({ batch, attempt }) => {
        compactionCalls += 1;
        // Verify JSON retry works when the first call returns malformed output
        if (compactionCalls === 1 && attempt === 1) {
          return "not valid json at all";
        }
        return JSON.stringify({
          summaryText: `归档了 ${batch.length} 条商城改版与数据看板穿插对话，保持项目边界清晰。`,
          keyDecisions: [
            "商城改版上线底线为周五 18:00",
            "数据看板复购率口径剔除内部测试单",
          ],
          memories: [
            {
              category: "decision",
              title: "商城改版上线底线",
              content: "陈总确认商城改版上线底线为周五 18:00。",
              topicName: "商城改版",
            },
            {
              category: "rule",
              title: "数据看板复购率口径",
              content: "对外看板统一剔除内部测试单。",
              topicName: "数据看板",
            },
          ],
        });
      },
    });

    const observedPrompts: string[] = [];
    const leadChat = new LeadChatService({
      spaces,
      gateway,
      contextEngine,
      emitEvent: (e) => events.push(e),
      streamRunner: async function* ({ system }) {
        observedPrompts.push(system);
        yield "收到，已同步跟进。";
      },
    });

    // Simulate 64 user turns (128 total messages) alternating between two topics
    // Turn 1 includes a very specific archived detail that must stay searchable via FTS5.
    leadChat.sendUserMessage({
      spaceId: workSpace.id,
      topicId: topicMall.id,
      content: "第一轮记录：陈总确认商城改版灰度令牌是 ALPHA-9942，上线底线周五 18:00。",
    });
    await leadChat.waitForIdle(workSpace.id);

    for (let turn = 2; turn <= 64; turn += 1) {
      const isMall = turn % 2 === 0;
      leadChat.sendUserMessage({
        spaceId: workSpace.id,
        topicId: isMall ? topicMall.id : topicBi.id,
        content: isMall
          ? `第 ${turn} 轮商城改版进展同步：支付回调与登录刷新检查项 #${turn}`
          : `第 ${turn} 轮数据看板进展同步：留存率与复购率 SQL 口径核对 #${turn}`,
      });
      await leadChat.waitForIdle(workSpace.id);
    }

    // 1. Rolling compaction triggered multiple times automatically & kept L1 bounded
    const summaries = spaces.listSummaries(workSpace.id, 50);
    expect(summaries.length).toBeGreaterThanOrEqual(3);
    const unarchivedAfter = spaces.listUnarchivedMessages(workSpace.id);
    expect(unarchivedAfter.length).toBeLessThan(40);

    // 2. L3 memories were automatically extracted with proper Topic mapping
    const memories = spaces.listMemories(workSpace.id);
    const mallMem = memories.find((m) => m.title === "商城改版上线底线");
    const biMem = memories.find((m) => m.title === "数据看板复购率口径");
    expect(mallMem?.topicId).toBe(topicMall.id);
    expect(biMem?.topicId).toBe(topicBi.id);

    // 3. Manual user correction & pin on L3 memory immediately reflects in next turn's context
    //    and is protected from being overwritten by subsequent AI compaction
    const edited = spaces.upsertMemory({
      spaceId: workSpace.id,
      id: mallMem!.id,
      topicId: topicMall.id,
      category: "decision",
      title: "商城改版上线底线",
      content: "经与陈总重新协商，底线调整为下周一 12:00。",
      pinned: true,
      updatedBy: "user",
    });
    expect(edited.pinned).toBe(true);

    const nextContext = contextEngine.assembleLeadContext({
      spaceId: workSpace.id,
    });
    expect(nextContext.system).toContain("底线调整为下周一 12:00");
    expect(nextContext.system).toContain("归档摘要");
    expect(nextContext.stats.l2SummaryCount).toBeGreaterThanOrEqual(3);
    expect(nextContext.stats.l1MessageCount).toBeLessThan(40);

    // 4. Archived turn #1 original text is NEVER destroyed and is recalled via FTS5
    const archivedMatches = spaces.searchMessages(workSpace.id, "ALPHA-9942");
    expect(archivedMatches).toHaveLength(1);
    expect(archivedMatches[0]?.archivedInSummaryId).not.toBeNull();
    expect(archivedMatches[0]?.content).toContain("ALPHA-9942");

    // Also verify Chinese FTS5 recall on archived messages
    const cnMatches = spaces.searchMessages(workSpace.id, "灰度令牌");
    expect(cnMatches).toHaveLength(1);
    expect(cnMatches[0]?.id).toBe(archivedMatches[0]?.id);
  });

  it("falls back safely to deterministic summary when compaction JSON keeps failing", async () => {
    const { spaces, gateway, events } = createHarness();
    const space = spaces.create({ name: "降级验证" });

    for (let i = 0; i < 12; i += 1) {
      spaces.appendMessage({
        spaceId: space.id,
        senderType: i % 2 === 0 ? "user" : "lead",
        content: `测试消息内容编号 ${i}`,
      });
    }

    const engine = new ContextEngine({
      spaces,
      gateway,
      emitEvent: (e) => events.push(e),
      config: { compactMessageThreshold: 10, keepRecentMessages: 4 },
      compactionTextRunner: async () => "invalid-json",
    });

    const result = await engine.compactSpace(space.id);
    expect(result).not.toBeNull();
    expect(result?.usedFallback).toBe(true);
    expect(result?.archivedCount).toBe(8);
    expect(spaces.listUnarchivedMessages(space.id)).toHaveLength(4);
  });

  it("exposes connector action parameter signatures and open pending cards in lead context", () => {
    const { spaces, plugins, tasks, gateway, events } = createHarness();
    const space = spaces.create({ name: "工作" });
    const lead = spaces.ensureLeadBot(space.id);

    const account = plugins.upsertAccount({
      connectorId: "whatsapp",
      displayName: "WhatsApp（个人号）",
      authState: "connected",
    });
    plugins.bindScope({
      spaceId: space.id,
      accountId: account.id,
      scopeExternalId: "111163014643803@lid",
      scopeName: "李超伟",
      scopeType: "chat",
    });

    const pending = tasks.createPendingItem({
      spaceId: space.id,
      botId: lead.id,
      kind: "action_approval",
      title: "发送 WhatsApp 消息给 李超伟 (111163014643803@lid)",
      preview: { summary: "发送 WhatsApp 消息给 李超伟 (111163014643803@lid)" },
    });
    spaces.appendMessage({
      spaceId: space.id,
      senderType: "lead",
      senderBotId: lead.id,
      kind: "pending_notice",
      content: pending.title,
      meta: { pendingId: pending.id },
    });

    const registry = new ConnectorRegistry();
    registry.register(whatsappConnector);
    const engine = new ContextEngine({
      spaces,
      gateway,
      connectors: registry,
      plugins,
      emitEvent: (e) => events.push(e),
    });

    const ctx = engine.assembleLeadContext({ spaceId: space.id });
    expect(ctx.system).toContain("whatsapp_send_message({ jid, text })");
    expect(ctx.system).toContain("必须实际调用对应的写入/预览卡片工具");
    expect(ctx.system).toContain(`[pending id:${pending.id}] ${pending.title}`);
    expect(ctx.messages).toContainEqual({
      role: "assistant",
      content: `[系统确认卡片 · 待用户点击确认] ${pending.title}`,
    });
  });

  it("registers typed connector tools and auto-corrects hallucinated preview-card replies", async () => {
    const { spaces, plugins, tasks, secrets, gateway, events } = createHarness();
    await secrets.set("model:provider:deepseek", "sk-test-key");

    const space = spaces.create({ name: "工作" });
    const account = plugins.upsertAccount({
      connectorId: "whatsapp",
      displayName: "WhatsApp（个人号）",
      authState: "connected",
    });
    await secrets.set(account.secretRef, JSON.stringify({ accountId: account.id }));
    plugins.bindScope({
      spaceId: space.id,
      accountId: account.id,
      scopeExternalId: "8618673178776@s.whatsapp.net",
      scopeName: "良知",
      scopeType: "chat",
    });

    const registry = new ConnectorRegistry();
    registry.register(whatsappConnector);
    const pluginHost = new PluginHost({
      connectors: registry,
      plugins,
      spaces,
      tasks,
      secrets,
      emitEvent: (e) => events.push(e),
    });
    const contextEngine = new ContextEngine({
      spaces,
      gateway,
      connectors: registry,
      plugins,
      emitEvent: (e) => events.push(e),
    });

    let callCount = 0;
    const leadChat = new LeadChatService({
      spaces,
      gateway,
      contextEngine,
      connectors: registry,
      plugins,
      pluginHost,
      emitEvent: (e) => events.push(e),
      streamRunner: async function* ({ tools, messages, forceFirstStepTools }) {
        callCount += 1;
        expect(tools.whatsapp_send_message).toBeDefined();
        if (callCount === 1) {
          expect(forceFirstStepTools).toBeUndefined();
          // Simulate model hallucinating a preview card with quoted button label without calling any tool
          yield "请确认：\n\n- **收件人**：李良知（`8618673178776@s.whatsapp.net`）\n- **内容**：你好\n\n点下方卡片的「确认发送」即发出。";
          return;
        }
        // Corrective retry must force Step 0 to invoke a write tool
        expect(forceFirstStepTools).toContain("whatsapp_send_message");
        expect(messages.at(-1)?.content).toContain("系统纠偏");
        const exec = (
          tools.whatsapp_send_message as unknown as {
            execute?: (
              input: Record<string, unknown>,
              opts: Record<string, unknown>,
            ) => Promise<unknown>;
          }
        )?.execute;
        expect(exec).toBeDefined();
        await exec!(
          { jid: "8618673178776@s.whatsapp.net", text: "你好" },
          { toolCallId: "tc-1", messages },
        );
        yield "已生成预览卡片，请点击下方确认发送。";
      },
    });

    leadChat.sendUserMessage({
      spaceId: space.id,
      content: "给李良知发送你好",
    });
    await leadChat.waitForIdle(space.id);

    expect(callCount).toBe(2);
    const openPending = spaces.listOpenPendingItems(space.id);
    expect(openPending).toHaveLength(1);
    expect(openPending[0]?.title).toContain("8618673178776@s.whatsapp.net");
    expect(
      spaces
        .listRecentMessages(space.id, 10)
        .some((m) => m.kind === "pending_notice"),
    ).toBe(true);
  });
});
