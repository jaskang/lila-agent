import { createDefaultConnectorRegistry } from "@lila/plugins";
import { resolveCorePaths } from "./paths.js";
import { CoreWsServer, loadOrCreateCoreToken } from "./server/ws-server.js";
import { openCoreDatabase } from "./storage/db.js";
import { GroupRepository } from "./storage/groups.js";

const DEFAULT_PORT = Number(process.env.LILA_CORE_PORT ?? 47890);

async function bootstrap(): Promise<void> {
  const paths = resolveCorePaths();
  const token = loadOrCreateCoreToken(paths.tokenPath);
  const db = openCoreDatabase(paths.dbPath);
  const groups = new GroupRepository(db);
  const connectors = createDefaultConnectorRegistry();

  if (groups.list().length === 0) {
    groups.create({
      name: "主工作群",
      templateId: "work-default",
      description: "默认工作域：统筹日常多项目事务、外部消息汇总与异步任务。",
    });
  }

  const server = new CoreWsServer({
    port: DEFAULT_PORT,
    token,
    groups,
    connectors,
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
