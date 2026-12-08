import { createDefaultConnectorRegistry } from "@lila/plugins";
import { ModelGateway } from "./model/gateway.js";
import { resolveCorePaths } from "./paths.js";
import { CoreSecretStore } from "./secrets/secret-store.js";
import { CoreWsServer, loadOrCreateCoreToken } from "./server/ws-server.js";
import { openCoreDatabase } from "./storage/db.js";
import { ModelSettingsRepository } from "./storage/model-settings.js";
import { PluginRepository } from "./storage/plugins.js";
import { SpaceRepository } from "./storage/spaces.js";
import { TaskRepository } from "./storage/tasks.js";

const DEFAULT_PORT = Number(process.env.LILA_CORE_PORT ?? 47890);

async function bootstrap(): Promise<void> {
  const paths = resolveCorePaths();
  const token = loadOrCreateCoreToken(paths.tokenPath);
  const db = openCoreDatabase(paths.dbPath);
  const spaces = new SpaceRepository(db);
  const tasks = new TaskRepository(db);
  const plugins = new PluginRepository(db);
  const modelSettings = new ModelSettingsRepository(db);
  const secrets = new CoreSecretStore({ dataDir: paths.dataDir });
  const gateway = new ModelGateway(secrets);
  const connectors = createDefaultConnectorRegistry();

  modelSettings.ensureDefaults();
  modelSettings.syncGateway(gateway);

  if (spaces.list().length === 0) {
    spaces.create({
      name: "工作",
      templateId: "work-default",
      description: "默认工作域：统筹日常多项目事务、外部消息汇总与异步任务。",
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
    tasks,
    plugins,
    connectors,
    modelSettings,
    gateway,
    secrets,
    dataDir: paths.dataDir,
    artifactsDir: paths.artifactsDir,
  });

  const port = await server.ready();
  console.info(`[lila-core] listening on ws://127.0.0.1:${port} (db: ${paths.dbPath})`);

  const shutdown = async () => {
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
