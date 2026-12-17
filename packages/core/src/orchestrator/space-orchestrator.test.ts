import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDefaultConnectorRegistry } from "@lila/plugins";
import type { ServerEvent } from "@lila/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { classifyShellCommand } from "../coding/command-guard.js";
import type { CodingExecutor, CodingTaskBrief } from "../coding/executor.js";
import { CodingExecutorRegistry } from "../coding/registry.js";
import { SpaceReadOnlyMcpServer } from "../coding/space-readonly-mcp.js";
import { ModelGateway } from "../model/gateway.js";
import { PluginHost } from "../plugins/plugin-host.js";
import { InMemorySecretStore } from "../secrets/secret-store.js";
import { openCoreDatabase } from "../storage/db.js";
import { PluginRepository } from "../storage/plugins.js";
import { SpaceRepository } from "../storage/spaces.js";
import { TaskRepository } from "../storage/tasks.js";
import { SpaceOrchestrator } from "./space-orchestrator.js";

describe("M2 SpaceOrchestrator, command guard, and multi-backend CodingExecutor", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it("classifies read/test commands as sandboxed and blocks high-risk git/gh/secret commands for approval", () => {
    expect(classifyShellCommand("git status").action).toBe("allow_sandboxed");
    expect(classifyShellCommand("pnpm test && git diff").action).toBe(
      "allow_sandboxed",
    );
    expect(classifyShellCommand("gh pr view 42").action).toBe("allow_sandboxed");

    expect(classifyShellCommand("git push origin main").action).toBe(
      "require_approval",
    );
    expect(classifyShellCommand("gh pr create --title fix").action).toBe(
      "require_approval",
    );
    expect(classifyShellCommand("cat ~/.ssh/id_rsa").action).toBe(
      "require_approval",
    );
    expect(classifyShellCommand("rm -rf ~").action).toBe("require_approval");
  });

  it("runs async task with approval gate, idempotent resolve, steer, diff artifact, and lead report", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lila-m2-"));
    const workspaceDir = mkdtempSync(join(tmpdir(), "lila-ws-"));
    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const spaces = new SpaceRepository(db);
    const tasks = new TaskRepository(db);
    const gateway = new ModelGateway(new InMemorySecretStore());
    const events: ServerEvent[] = [];

    cleanups.push(() => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
      rmSync(workspaceDir, { recursive: true, force: true });
    });

    const space = spaces.create({ name: "工作", templateId: "work-default" });
    spaces.bindLocalWorkspaceScope({
      spaceId: space.id,
      directoryPath: workspaceDir,
    });
    const engineer = spaces.upsertBot({
      spaceId: space.id,
      roleKey: "engineer",
      name: "工程师",
      executorKind: "agy_acp",
    });

    const steeredInstructions: string[] = [];
    let observedResumeSession: string | undefined;

    const fakeAgyExecutor: CodingExecutor = {
      kind: "agy_acp",
      async steer(_taskId, instruction) {
        steeredInstructions.push(instruction);
      },
      async runTask(brief, { onStep, requestApproval }) {
        observedResumeSession = brief.resumeSessionId;
        onStep({ type: "thought", summary: "正在定位登录并发刷新问题" });

        const decision = await requestApproval({
          title: "推送分支并创建 PR",
          summary: "git push origin fix/login",
          command: "git push origin fix/login",
          warning: "将推送至远程仓库",
        });

        expect(decision.approved).toBe(true);
        onStep({ type: "tool_result", summary: "单测全部通过 14/14" });

        return {
          summary: "已合并并发刷新请求并补齐 3 个单测。",
          changedFiles: ["src/auth/token-refresh.ts"],
          diffText:
            "--- a/src/auth/token-refresh.ts\n+++ b/src/auth/token-refresh.ts\n-if (isRefreshing) return null;\n+if (inflightRefresh) return inflightRefresh;\n",
          externalSessionId: "acp-sess-1001",
        };
      },
    };

    const executors = new CodingExecutorRegistry(gateway, {
      agy_acp: fakeAgyExecutor,
    });
    const orchestrator = new SpaceOrchestrator({
      spaces,
      tasks,
      gateway,
      executors,
      artifactsDir: join(dir, "artifacts"),
      emitEvent: (ev) => events.push(ev),
    });

    const dispatched = orchestrator.dispatchTask({
      spaceId: space.id,
      botId: engineer.id,
      title: "修复并发登录刷新 Bug",
      objective: "定位并修复并发刷新丢失登录态的问题",
    });

    // Wait until pending approval is created
    for (let i = 0; i < 120; i += 1) {
      if (tasks.listPendingByTask(dispatched.id).length > 0) break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const pendingList = tasks.listPendingByTask(dispatched.id);
    expect(pendingList).toHaveLength(1);
    expect(tasks.getTask(dispatched.id)?.status).toBe("waiting_user");

    // Steer mid-task
    await orchestrator.steerTask(dispatched.id, "记得补充超时边界测试");
    expect(steeredInstructions).toEqual(["记得补充超时边界测试"]);

    // Approve pending item (and verify duplicate resolve is rejected idempotently)
    const pendingId = pendingList[0]!.id;
    orchestrator.resolvePending(pendingId, "approved");
    expect(() => orchestrator.resolvePending(pendingId, "approved")).toThrow(
      /已处理/,
    );

    await orchestrator.waitForAllTasks();

    const inspected = orchestrator.inspectTask(dispatched.id)!;
    expect(inspected.task.status).toBe("completed");
    expect(inspected.task.externalSessionId).toBe("acp-sess-1001");
    expect(inspected.steps.length).toBeGreaterThanOrEqual(3);
    expect(inspected.artifacts).toHaveLength(1);
    expect(existsSync(inspected.artifacts[0]!.filePath)).toBe(true);

    // Lead automatically posted task_report in main thread
    const messages = spaces.listRecentMessages(space.id, 20);
    expect(messages.some((m) => m.kind === "task_report")).toBe(true);

    // Verify restart recovery & resume passes externalSessionId back to executor
    tasks.updateTask(dispatched.id, { status: "running" });
    const interrupted = orchestrator.recoverInterruptedOnBoot();
    expect(interrupted.some((t) => t.id === dispatched.id)).toBe(true);
    expect(tasks.getTask(dispatched.id)?.status).toBe("interrupted");

    orchestrator.resumeTask(dispatched.id);
    for (let i = 0; i < 40; i += 1) {
      const pendingAfterResume = tasks
        .listPendingByTask(dispatched.id)
        .find((p) => p.status === "pending");
      if (pendingAfterResume) {
        orchestrator.resolvePending(pendingAfterResume.id, "approved");
        break;
      }
      await new Promise((r) => setTimeout(r, 15));
    }
    await orchestrator.waitForAllTasks();
    expect(observedResumeSession).toBe("acp-sess-1001");
  });

  it("allows any worker bot to use agy_acp without local repo via scratch workspace and scoped read-only MCP", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lila-agy-mcp-"));
    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const spaces = new SpaceRepository(db);
    const tasks = new TaskRepository(db);
    const plugins = new PluginRepository(db);
    const secrets = new InMemorySecretStore();
    const gateway = new ModelGateway(secrets);
    const connectors = createDefaultConnectorRegistry();
    const pluginHost = new PluginHost({
      connectors,
      plugins,
      spaces,
      tasks,
      secrets,
      emitEvent: () => undefined,
    });
    const mcpServer = new SpaceReadOnlyMcpServer({
      spaces,
      plugins,
      pluginHost,
      connectors,
    });

    cleanups.push(() => {
      void mcpServer.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    // Two isolated spaces to verify strict space boundary
    const spaceA = spaces.create({ name: "研发空间", templateId: "work-default" });
    const spaceB = spaces.create({ name: "隐私空间", templateId: "personal" });

    spaces.upsertMemory({
      spaceId: spaceA.id,
      category: "decision",
      title: "发布窗口",
      content: "每周四下午 4 点统一发版",
      updatedBy: "user",
    });
    spaces.upsertMemory({
      spaceId: spaceB.id,
      category: "fact",
      title: "私密口令",
      content: "SECRET_FROM_SPACE_B",
      updatedBy: "user",
    });
    spaces.appendMessage({
      spaceId: spaceA.id,
      senderType: "user",
      kind: "chat",
      content: "请核对客户演示账号与周四发版计划",
    });

    const researcher = spaces.upsertBot({
      spaceId: spaceA.id,
      roleKey: "researcher",
      name: "调研专员",
      systemPrompt: "你是资深调研专员，输出结构化结论。",
      executorKind: "agy_acp",
      executorConfig: {
        model: "gemini-4-neon",
        reasoningEffort: "medium",
        mode: "auto",
      },
    });

    let capturedBrief: CodingTaskBrief | null = null;
    let mcpMemoriesResult = "";
    let mcpWriteRejected = false;
    let capturedUrl = "";
    let capturedAuth = "";

    const fakeAgyExecutor: CodingExecutor = {
      kind: "agy_acp",
      async runTask(brief) {
        capturedBrief = brief;
        const srv = brief.mcpServers?.[0];
        expect(srv).toBeDefined();
        capturedUrl = srv!.url;
        capturedAuth = srv!.headers?.[0]?.value ?? "";

        const callMcp = async (id: number, method: string, params: Record<string, unknown>) => {
          const res = await fetch(capturedUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: capturedAuth,
            },
            body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
          });
          expect(res.status).toBe(200);
          return (await res.json()) as {
            result?: { isError?: boolean; content?: Array<{ text: string }> };
          };
        };

        await callMcp(1, "initialize", { protocolVersion: "2025-03-26" });
        const memRes = await callMcp(2, "tools/call", {
          name: "list_space_memories",
          arguments: {},
        });
        mcpMemoriesResult = memRes.result?.content?.[0]?.text ?? "";

        // Attempt a non-read connector action through read_plugin_detail -> must be rejected
        const writeRes = await callMcp(3, "tools/call", {
          name: "read_plugin_detail",
          arguments: {
            connectorId: "email",
            actionName: "send_email",
            input: { to: "test@example.com", subject: "test", body: "hi" },
          },
        });
        mcpWriteRejected = Boolean(writeRes.result?.isError);

        return {
          summary: "已完成调研并读取空间记忆。",
          changedFiles: [],
        };
      },
    };

    const orchestrator = new SpaceOrchestrator({
      spaces,
      tasks,
      gateway,
      executors: new CodingExecutorRegistry(gateway, { agy_acp: fakeAgyExecutor }),
      artifactsDir: join(dir, "artifacts"),
      workspacesDir: join(dir, "bot-workspaces"),
      spaceMcpServer: mcpServer,
      emitEvent: () => undefined,
    });

    // Dispatch WITHOUT binding any local workspace directory
    const task = orchestrator.dispatchTask({
      spaceId: spaceA.id,
      botId: researcher.id,
      title: "整理发版窗口与近期上下文",
      objective: "查询当前空间记忆并总结发版安排",
    });

    await orchestrator.waitForAllTasks();

    expect(tasks.getTask(task.id)?.status).toBe("completed");
    expect(capturedBrief).not.toBeNull();
    expect(capturedBrief!.isScratchWorkspace).toBe(true);
    expect(existsSync(capturedBrief!.workspaceDir)).toBe(true);
    expect(capturedBrief!.botName).toBe("调研专员");
    expect(capturedBrief!.systemPrompt).toContain("资深调研专员");
    expect(capturedBrief!.executorConfig?.model).toBe("gemini-4-neon");

    // Space A memory visible, Space B memory strictly isolated
    expect(mcpMemoriesResult).toContain("每周四下午 4 点统一发版");
    expect(mcpMemoriesResult).not.toContain("SECRET_FROM_SPACE_B");
    expect(mcpWriteRejected).toBe(true);

    // Token must be revoked immediately after task finishes
    const afterRes = await fetch(capturedUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: capturedAuth,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list", params: {} }),
    });
    expect(afterRes.status).toBe(401);
  });
});
