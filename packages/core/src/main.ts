import { rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDefaultConnectorRegistry } from "@lila/plugins";
import { PROTOCOL_VERSION } from "@lila/protocol";
import { ModelGateway } from "./model/gateway.js";
import { resolveCorePaths } from "./paths.js";
import { CoreSecretStore } from "./secrets/secret-store.js";
import { CoreWsServer, loadOrCreateCoreToken } from "./server/ws-server.js";
import { openCoreDatabase } from "./storage/db.js";
import { AttachmentRepository } from "./storage/attachments.js";
import { ModelSettingsRepository } from "./storage/model-settings.js";
import { ModelUsageRepository } from "./storage/model-usage.js";
import { PluginRepository } from "./storage/plugins.js";
import { SpaceRepository } from "./storage/spaces.js";
import { TaskRepository } from "./storage/tasks.js";

const DEFAULT_PORT = Number(process.env.LILA_CORE_PORT ?? 47890);

async function bootstrap(): Promise<void> {
  const paths = resolveCorePaths();
  const token = loadOrCreateCoreToken(paths.tokenPath);
  const db = openCoreDatabase(paths.dbPath);
  const spaces = new SpaceRepository(db);
  const attachments = new AttachmentRepository(db, paths.attachmentsDir);
  const tasks = new TaskRepository(db);
  const plugins = new PluginRepository(db);
  const modelSettings = new ModelSettingsRepository(db);
  const modelUsage = new ModelUsageRepository(db);
  const secrets = new CoreSecretStore({ dataDir: paths.dataDir });
  const gateway = new ModelGateway(secrets);
  const connectors = createDefaultConnectorRegistry();

  modelSettings.ensureDefaults();
  modelSettings.syncGateway(gateway);

  if (spaces.list().length === 0) {
    spaces.create({
      name: "工作",
      templateId: "work-default",
      description: "把日常工作里的消息、待办和代码交给 Lila 一起打理。",
    });
  } else {
    for (const space of spaces.list()) {
      spaces.ensureLeadBot(space.id);
    }
  }

  const server = new CoreWsServer({
    port: DEFAULT_PORT,
    token,
    spaces,
    attachments,
    tasks,
    plugins,
    connectors,
    modelSettings,
    modelUsage,
    gateway,
    secrets,
    dataDir: paths.dataDir,
    artifactsDir: paths.artifactsDir,
    workspacesDir: paths.workspacesDir,
  });

  const port = await server.ready();
  const entryPath = fileURLToPath(import.meta.url);
  const entryMtimeMs = statSync(entryPath).mtimeMs;
  writeFileSync(
    paths.runtimeInfoPath,
    `${JSON.stringify(
      {
        pid: process.pid,
        port,
        protocolVersion: PROTOCOL_VERSION,
        entryPath,
        entryMtimeMs,
        startedAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  );
  console.info(`[lila-core] listening on ws://127.0.0.1:${port} (db: ${paths.dbPath})`);

  const shutdown = async () => {
    try {
      rmSync(paths.runtimeInfoPath, { force: true });
    } catch {
      // ignore
    }
    await server.close();
    db.close();
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown();
  });
  process.on("SIGTERM", () => {
    void shutdown();
  });
}

void bootstrap();
