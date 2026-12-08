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

const MOCK_MCP_SERVER_SCRIPT = `
import { createInterface } from "node:readline";

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  const msg = JSON.parse(trimmed);
  if (msg.id === undefined) return;

  if (msg.method === "initialize") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "mock-mcp", version: "1.0.0" },
      },
    }) + "\\n");
    return;
  }

  if (msg.method === "tools/list") {
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        tools: [
          {
            name: "get_status",
            description: "Read deployment status",
            inputSchema: { type: "object", properties: { env: { type: "string" } } },
            annotations: { readOnlyHint: true },
          },
          {
            name: "deploy_release",
            description: "Deploy a release tag",
            inputSchema: { type: "object", properties: { tag: { type: "string" } }, required: ["tag"] },
          },
        ],
      },
    }) + "\\n");
    return;
  }

  if (msg.method === "tools/call") {
    const { name, arguments: args } = msg.params;
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        content: [{ type: "text", text: JSON.stringify({ called: name, args }) }],
      },
    }) + "\\n");
    return;
  }

  process.stdout.write(JSON.stringify({
    jsonrpc: "2.0",
    id: msg.id,
    result: {},
  }) + "\\n");
});
`;

describe("M5 mcp-bridge connector with stdio MCP Server and approval governance", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it("discovers MCP tools as scopes, allows read-only calls, and gates write/unknown tools behind PendingItem approval", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lila-mcp-"));
    const serverPath = join(dir, "mock-mcp-server.mjs");
    writeFileSync(serverPath, MOCK_MCP_SERVER_SCRIPT, "utf8");

    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const spaces = new SpaceRepository(db);
    const tasks = new TaskRepository(db);
    const plugins = new PluginRepository(db);
    const secrets = new InMemorySecretStore();
    const connectors = createDefaultConnectorRegistry();
    const events: ServerEvent[] = [];

    cleanups.push(() => {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    const pluginHost = new PluginHost({
      connectors,
      plugins,
      spaces,
      tasks,
      secrets,
      emitEvent: (ev) => events.push(ev),
    });

    const space = spaces.create({ name: "研发运维" });
    const leadBot = spaces.ensureLeadBot(space.id);

    // 1. Connect stdio MCP server & verify tools discovery
    const { account } = await pluginHost.startAuth({
      connectorId: "mcp-bridge",
      params: {
        transport: "stdio",
        name: "发布系统",
        command: process.execPath,
        args: [serverPath],
      },
    });
    expect(account.displayName).toBe("MCP · 发布系统");

    const scopes = await pluginHost.listAccountScopes(account.id);
    expect(scopes.scopes.map((s) => s.externalId)).toEqual([
      "get_status",
      "deploy_release",
    ]);

    for (const sc of scopes.scopes) {
      plugins.bindScope({
        spaceId: space.id,
        accountId: account.id,
        scopeExternalId: sc.externalId,
        scopeName: sc.name,
        scopeType: sc.scopeType,
      });
    }

    // 2. Read-only tool executes directly
    const readRes = await pluginHost.invokeAction({
      spaceId: space.id,
      botId: leadBot.id,
      connectorId: "mcp-bridge",
      actionName: "call_read_tool",
      input: { toolName: "get_status", arguments: { env: "prod" } },
    });
    expect(readRes.executed).toBe(true);
    expect(JSON.stringify(readRes.output)).toContain("get_status");

    // 3. Attempting to call write/unknown tool via call_read_tool is hard-rejected
    await expect(
      pluginHost.invokeAction({
        spaceId: space.id,
        botId: leadBot.id,
        connectorId: "mcp-bridge",
        actionName: "call_read_tool",
        input: { toolName: "deploy_release", arguments: { tag: "v1.0.0" } },
      }),
    ).rejects.toThrow(/未标注为只读/);

    // 4. Write/unknown tool via call_tool is 100% intercepted into PendingItem, editable before approve
    const writeProposal = await pluginHost.invokeAction({
      spaceId: space.id,
      botId: leadBot.id,
      connectorId: "mcp-bridge",
      actionName: "call_tool",
      input: { toolName: "deploy_release", arguments: { tag: "v1.0.0" } },
    });
    expect(writeProposal.executed).toBe(false);
    expect(writeProposal.pendingItem).toBeDefined();

    const executed = await pluginHost.resolveConnectorPending(
      writeProposal.pendingItem!.id,
      "edited_approved",
      { draft: JSON.stringify({ tag: "v1.0.1-hotfix" }) },
    );
    expect(JSON.stringify(executed.output)).toContain("v1.0.1-hotfix");
  });
});
