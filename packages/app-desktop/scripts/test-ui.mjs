import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { openCoreDatabase } from "../../core/dist/storage/db.js";
import { SpaceRepository } from "../../core/dist/storage/spaces.js";
import { TaskRepository } from "../../core/dist/storage/tasks.js";

const server = await createServer({
  configFile: resolve(import.meta.dirname, "../vite.preview.config.ts"),
  server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  cacheDir: resolve(import.meta.dirname, "../node_modules/.vite-ui-test"),
  logLevel: "error",
});
let browser, page, step;
const db = openCoreDatabase(":memory:");
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  });
  page = await browser.newPage({ viewport: { width: 960, height: 720 } });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.setDefaultTimeout(10000);
  const start = async (name) => {
    step = name;
    console.log(name);
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByLabel("消息", { exact: true }).waitFor();
    await page.evaluate(async () => {
      window.store = (await import("/src/store/workspace-store.ts")).useWorkspaceStore;
    });
  };
  const nav = (name) => page.locator(`nav button[title="${name}"]`).click();
  const key = (name) => page.keyboard.press(name);
  const text = (label) => page.getByText(label, { exact: true }).first();
  const field = (pattern) => page.getByPlaceholder(pattern);
  await start("本机 WhatsApp 连接失败后重试并选择关注范围");
  await page.evaluate(async () => {
    const client = (await import("/src/lib/core-client.ts")).coreClient;
    const account = {
      id: "whatsapp-local", connectorId: "whatsapp", authState: "connected",
      displayName: "WhatsApp · 本机只读", meta: {},
    };
    let attempts = 0;
    client.request = async (cmd) => {
      if (cmd.type === "whatsapp.connect") {
        if (!attempts++) throw new Error("找不到 wa-mcp");
        return { account, accounts: [account] };
      }
      if (cmd.type === "connector.scopes.list") {
        return { scopes: [{ externalId: "1@g.us", name: "WA fixture", scopeType: "group" }] };
      }
      throw new Error(cmd.type);
    };
    store.setState({ coreStatus: "connected", coreSynced: true, hasHydratedOnce: true, connectorAccounts: [] });
    store.getState().openAppSettings("accounts");
  });
  await page.getByText("本机只读，同步 WhatsApp Desktop 可见消息").locator("../../..").getByRole("button", { name: "连接" }).click();
  const wa = page.getByRole("dialog", { name: "连接本机 WhatsApp" });
  await wa.getByText(/跨聊天查询/).waitFor();
  const connect = wa.getByRole("button", { name: "连接并选择关注范围" });
  await connect.click();
  await wa.getByText("找不到 wa-mcp").waitFor();
  await connect.click();
  await text("WA fixture").waitFor();
  assert.deepEqual(errors, []);

  await start("逐字输入兼容网关地址");
  await page.evaluate(() => {
    const space = store.getState().spaces[0];
    store.setState({
      modelSettings: { profiles: [], providers: [] },
      spaces: [{ ...space, messages: [], pendingItems: [], scopes: [], memories: [] }],
    });
  });
  await text("兼容网关").click();
  const url = page.locator("#welcome-base-url");
  await url.selectText();
  await url.pressSequentially("https://api.example.org/v1", { delay: 15 });
  assert.equal(await url.inputValue(), "https://api.example.org/v1");
  assert.equal(await page.locator("#welcome-api-key").inputValue(), "");

  await start("ChatGPT 授权后显式选择模型，保持其他用途不变");
  await page.evaluate(async () => {
    const client = (await import("/src/lib/core-client.ts")).coreClient;
    const space = store.getState().spaces[0];
    const settings = {
      providers: [{ id: "default", kind: "deepseek", name: "DeepSeek", hasSecret: false }],
      profiles: ["lead", "worker_reasoning", "worker_coding", "utility"].map((profile) => ({
        profile, providerId: "default", modelId: "deepseek-chat",
      })),
    };
    window.lila = { openExternal: async (url) => new URL(url).origin === "https://auth.openai.com" };
    client.request = async (cmd) => {
      switch (cmd.type) {
        case "model.chatgpt.quota":
          if (cmd.providerId !== "sub") throw new Error("错误的额度账号");
          return window.quotaOverride ?? {status:"ok", plan:"plus", updatedAt:Date.now(), windows:[
            {minutes:300,remainingPercent:82,resetsAt:Date.now()+3600000},
            {minutes:10080,remainingPercent:12,resetsAt:Date.now()+86400000},
          ]};
        case "model.usage.summary":
          return {
            range: cmd.range,
            since: new Date().toISOString(),
            updatedAt: Date.now(),
            totals: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0, requests: 0, avgLatencyMs: 0 },
            daily: [{ date: "2026-12-14", inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0, requests: 0 }],
            byProvider: [],
            byProfile: [],
          };
        case "model.provider.balance":
          return { status: "unsupported" };
        case "model.chatgpt.start":
          return { attempt: "demo", url: "https://auth.openai.com/api/accounts/authorize" };
        case "model.chatgpt.finish":
          settings.providers.push({ id: "sub", kind: "chatgpt", name: "ChatGPT", hasSecret: true });
          return { settings: structuredClone(settings), providerId: "sub" };
        case "model.provider.models":
          return { models: [{ id: "test-plan-model", label: "Test plan" }] };
        case "model.profile.update":
          settings.profiles = settings.profiles.map((p) => p.profile === cmd.profile
            ? { ...p, providerId: cmd.providerId, modelId: cmd.modelId } : p);
          return structuredClone(settings);
        default: throw new Error(cmd.type);
      }
    };
    store.setState({
      modelSettings: structuredClone(settings), coreStatus: "connected", coreSynced: true, hasHydratedOnce: true,
      spaces: [{ ...space, messages: [], pendingItems: [], scopes: [], memories: [] }],
    });
  });
  await text("ChatGPT 账号登录").click();
  await text("使用 ChatGPT 登录").click();
  await page.locator("#binding-model").click();
  await text("test-plan-model").click();
  const providerIds = () => page.evaluate(() => store.getState().modelSettings.profiles.map((p) => p.providerId));
  assert.deepEqual(await providerIds(), ["default", "default", "default", "default"]);
  await text("设为对话模型").click();
  await text("5 小时剩余 82% · 每周剩余 12%").click();
  await page.getByRole("progressbar", {name:"每周剩余额度"}).waitFor();
  await key("Escape");
  await page.evaluate(() => store.getState().openAppSettings("models"));
  await text("系统默认模型").waitFor();
  await text("查看用量与额度").click();
  await text("套餐额度与账户余额").waitFor();
  await text("剩余 82%").waitFor();
  await page.evaluate(() => { window.quotaOverride = {status:"ok",plan:"pro",updatedAt:Date.now(),
    windows:[{minutes:10080,remainingPercent:0}]}; });
  await page.getByRole("button",{name:"刷新额度"}).click();
  await text("剩余 0%").waitFor();
  assert.equal(await page.getByRole("progressbar").count(), 1);
  await page.evaluate(() => { window.quotaOverride = {status:"mismatch"}; });
  await page.getByRole("button",{name:"刷新额度"}).click();
  await page.getByText(/无法匹配账号/).waitFor();
  assert.equal(await page.getByRole("progressbar").count(), 0);
  assert.deepEqual(await providerIds(), ["sub", "default", "default", "default"]);

  await start("按会话保存回复要点并隔离主草稿");
  const composer = page.getByLabel("消息", { exact: true });
  await composer.fill("核算内部预算");
  await nav("外部动态");
  const intent = field(/输入回复要点/);
  const search = field(/搜索会话/);
  await search.fill("登录");
  await intent.fill("今天四点更新");
  await search.fill("周五");
  assert.equal(await intent.inputValue(), "");
  await intent.fill("约财务对账");
  await text("去对话起草").click();
  assert.equal(await composer.inputValue(), "核算内部预算");
  await text("切换到此草稿").click();
  assert.match(await composer.inputValue(), /英文回复.*繁体中文对照.*自行复制发送.*约财务对账/);
  await text("切换到此草稿").click();
  assert.equal(await composer.inputValue(), "核算内部预算");
  await text("返回外部动态").click();
  assert.equal(await search.inputValue(), "周五");
  await search.fill("登录");
  assert.equal(await intent.inputValue(), "今天四点更新");

  await start("切换空间恢复详细记忆，清除临时输入菜单");
  await composer.fill("@");
  await key("Control+2");
  await page.waitForFunction(() => store.getState().activeSpaceId === "personal");
  assert.equal(await composer.inputValue(), "");
  await key("Control+1");
  await nav("记忆");
  await text("新建").click();
  await field(/输入要让/).fill("仅统计正式订单");
  await key("Control+2");
  await page.waitForFunction(() => store.getState().activeSpaceId === "personal");
  await key("Control+1");
  await nav("记忆");
  assert.equal(await field(/输入要让/).inputValue(), "仅统计正式订单");

  await start("离线补充要求、切换任务与失败重试");
  await page.evaluate(async () => {
    window.lila = {};
    window.task = (id) =>
      store.setState({
        activeTaskId: id,
        sheetOpen: true,
        activeTaskDetail: {
          task: { title: id, id, status: "running", botId: "eng" },
          steps: [],
          artifacts: [],
        },
      });
    store.setState({ hasHydratedOnce: true, coreStatus: "reconnecting", coreSynced: false });
    task("任务甲");
    const client = (await import("/src/lib/core-client.ts")).coreClient;
    window.calls = 0;
    client.request = async () => {
      if (++window.calls === 1) throw new Error("模拟失败");
      return {};
    };
  });
  const steer = field(/给运行/);
  await steer.fill("排除测试订单");
  await steer.press("Enter");
  assert.equal(await steer.inputValue(), "排除测试订单");
  assert.equal(await page.evaluate(() => window.calls), 0);
  await page.evaluate(() => task("任务乙"));
  await page.getByLabel(/给任务补充要求：任务乙/).waitFor();
  assert.equal(await steer.inputValue(), "");
  await page.evaluate(() => {
    task("任务甲");
    store.setState({ coreStatus: "connected", coreSynced: true });
  });
  await steer.press("Enter");
  await page.waitForFunction(() => window.calls === 1);
  assert.equal(await steer.inputValue(), "排除测试订单");
  await steer.press("Enter");
  await page.waitForFunction(
    () =>
      window.calls === 2 && document.querySelector('[aria-label^="给任务补充要求"]').value === "",
  );

  await start("从应用设置搜索并预览动态，主动引用后聚焦输入框");
  await page.evaluate(async () => {
    const client = (await import("/src/lib/core-client.ts")).coreClient;
    client.request = async (req) =>
      req.type === "space.search_history"
        ? {
            memories: [],
            messages: [],
            events: [
              {
                id: "test",
                connectorId: "github",
                author: "CI",
                title: "本周交付",
                body: "待确认部署时间",
                occurredAt: new Date().toISOString(),
              },
            ],
          }
        : {};
    store.setState({ coreStatus: "connected", coreSynced: true });
  });
  await key("Control+,");
  await key("Control+k");
  await field(/搜索「工作」/).fill("本周交付");
  await text("本周交付").click();
  assert.equal(await page.evaluate(() => store.getState().appSettingsOpen), true);
  await text("引用追问").click();
  await page.waitForFunction(
    () => !store.getState().appSettingsOpen && document.activeElement?.id === "composer-input",
  );
  assert.equal(await page.evaluate(() => store.getState().quoteBySpace.work.sourceId), "test");

  await start("定时汇报编辑保留身份，新增草稿不串空间");
  await page.evaluate(async () => {
    window.commands = [];
    const client = (await import("/src/lib/core-client.ts")).coreClient;
    client.request = async (command) => {
      window.commands.push(command);
      return {};
    };
    store.setState({ coreStatus: "connected", coreSynced: true });
  });
  await nav("空间设置");
  await text("定时汇报").click();
  const scheduleName = field(/汇报名称/);
  await scheduleName.fill("客户报告");
  await page.evaluate(() => store.setState({ activeSpaceId: "personal" }));
  await page.waitForFunction(
    () => document.querySelector('input[placeholder*="汇报名称"]')?.value === "",
  );
  await page.evaluate(() => store.setState({ activeSpaceId: "work" }));
  await page.waitForFunction(
    () => document.querySelector('input[placeholder*="汇报名称"]')?.value === "客户报告",
  );
  await text("编辑").click();
  assert.equal(await scheduleName.inputValue(), "工作日早报");
  await page.getByLabel("推送时间").fill("00:00");
  await text("保存更改").click();
  const updates = await page.evaluate(() =>
    window.commands.filter((c) => c.type === "schedule.upsert"),
  );
  assert.equal(updates.length, 1);
  assert.equal(updates[0].id, "s1");
  assert.equal(updates[0].cronExpr, "0 0 * * 1-5");
  assert.equal(await scheduleName.inputValue(), "客户报告");
  await text("概览与主题").click();
  const topic = field(/新增主题/);
  await topic.fill("项".repeat(61));
  await topic.press("Enter");
  assert.equal(await topic.getAttribute("aria-invalid"), "true");
  await topic.fill("项".repeat(60));
  await topic.press("Enter");
  await page.waitForFunction(
    () => document.querySelector('input[placeholder*="新增主题"]')?.value === "",
  );
  assert.equal(
    await page.evaluate(() => window.commands.filter((c) => c.type === "topic.upsert").length),
    1,
  );

  await start("跨渠道通知直接显示目标动态，调整窗口时保留阅读宽度");
  await page.evaluate(() =>
    store.setState({ view: "feed", feedFilter: "email", eventTargetId: "ev-2" }),
  );
  await page.getByRole("dialog", { name: /PR #418/ }).waitFor();
  assert.equal(await page.evaluate(() => store.getState().feedFilter), "github");
  await key("Escape");
  await page.getByRole("dialog", { name: /PR #418/ }).waitFor({ state: "hidden" });
  await nav("对话");
  const widths = [];
  for (const width of [1120, 1121, 1200, 1201]) {
    await page.setViewportSize({ width, height: 720 });
    widths.push(await page.locator("main").evaluate((el) => el.clientWidth));
  }
  assert.equal(new Set(widths).size, 1);
  await page.setViewportSize({ width: 960, height: 720 });

  await start("旧审批在消息快照内外均能通过键盘定位");
  const spaces = new SpaceRepository(db);
  const tasks = new TaskRepository(db);
  const spaceId = spaces.create({ name: "交付计划", templateId: "work-default" }).id;
  const botId = spaces.ensureLeadBot(spaceId).id;
  const item = tasks.createPendingItem({
    spaceId,
    botId,
    kind: "action_approval",
    title: "发布本周的报告",
    preview: { summary: "请核对要发布的周报", botName: "Lila" },
  });
  spaces.appendMessage({
    spaceId,
    senderType: "worker",
    senderBotId: botId,
    kind: "pending_notice",
    content: "周报",
    meta: { pendingId: item.id },
  });
  for (let i = 1; i <= 500; i++) {
    spaces.appendMessage({ spaceId, senderType: "user", content: `第 ${i} 项进度如何` });
    if (![199, 200, 500].includes(i)) continue;
    await page.evaluate(async (snapshot) => {
      const client = (await import("/src/lib/core-client.ts")).coreClient;
      client.request = async () => snapshot;
      await store.getState().openSpaceFromCore(snapshot.space.id);
      store.setState({ activeSpaceId: snapshot.space.id });
    }, spaces.openSnapshot(spaceId));
    const trigger = page.locator("aside button").filter({ hasText: "发布本周的报告" }).first();
    await trigger.focus();
    await key("Enter");
    await page.waitForFunction((id) => {
      const el = document.getElementById("card-" + id);
      const box = el?.getBoundingClientRect();
      return el && document.activeElement === el && box.top >= 0 && box.top < innerHeight;
    }, item.id);
    await page.waitForFunction((id) => {
      const el = document.getElementById("card-" + id);
      return !el.classList.contains("lila-arrive-highlight");
    }, item.id);
    const rect = await page.locator("#card-" + item.id).boundingBox();
    assert.ok(rect && rect.y >= 0 && rect.y < page.viewportSize().height);
    await key("Escape");
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
  }
  await start("加载第 51 条任务并在已加载历史中搜索");
  for (let i = 1; i <= 51; i++)
    tasks.createTask({ spaceId, botId, title: `交付任务 ${i} 号`, brief: {} });
  const snapshot = spaces.openSnapshot(spaceId);
  assert.equal(snapshot.tasks.length, 50);
  const older = spaces.listTasks(spaceId, snapshot.tasks.at(-1).id);
  assert.equal(older.length, 1);
  await page.evaluate(
    async ({ snapshot, older }) => {
      const client = (await import("/src/lib/core-client.ts")).coreClient;
      client.request = async (req) =>
        req.type === "space.open" ? snapshot : { tasks: older, hasMore: false };
      await store.getState().openSpaceFromCore(snapshot.space.id);
      store.setState({
        activeSpaceId: snapshot.space.id,
        coreStatus: "connected",
        coreSynced: true,
      });
    },
    { snapshot, older },
  );
  await page.getByText(/后台任务记录/).click();
  await text("加载更早任务").click();
  await page.getByLabel("筛选已加载的任务").fill(older[0].title);
  await text(older[0].title).waitFor();
  await start("窄窗切换到第九个空间，大字号下打开状态抽屉");
  await page.evaluate(() => {
    const current = store.getState().spaces[0];
    store.setState({
      spaces: Array.from({ length: 9 }, (_, i) => ({
        ...current,
        id: String(i),
        name: "跨区域协作与项目交付 " + i,
      })),
      activeSpaceId: "0",
    });
  });
  await key("Control+9");
  await page.waitForFunction(() => {
    const rect = document.querySelector("header [aria-current]")?.getBoundingClientRect();
    return store.getState().activeSpaceId === "8" && rect?.right < innerWidth && rect.left > 0;
  });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await page.waitForFunction(() => store.getState().compactLayout);
  await page.locator("#toggle-right-pane-btn").click();
  await page.getByRole("dialog", { name: "空间状态" }).waitFor();
  await key("Escape");
  await page.getByRole("dialog", { name: "空间状态" }).waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log("界面回归通过");
} catch (error) {
  if (page) {
    const path = resolve(tmpdir(), `lila-ui-${Date.now()}.png`);
    await page.screenshot({ path });
    console.error({ step, viewport: page.viewportSize(), path });
  }
  throw error;
} finally {
  db.close();
  await browser?.close();
  await server.close();
}
