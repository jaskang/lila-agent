import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface CorePaths {
  dataDir: string;
  dbPath: string;
  tokenPath: string;
  runtimeInfoPath: string;
  artifactsDir: string;
  attachmentsDir: string;
  workspacesDir: string;
}

export function resolveCorePaths(overrideDataDir?: string): CorePaths {
  const dataDir =
    overrideDataDir ??
    process.env.LILA_DATA_DIR ??
    (process.platform === "darwin"
      ? join(homedir(), "Library", "Application Support", "Lila")
      : process.platform === "win32"
        ? join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Lila")
        : join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "lila"));

  const artifactsDir = join(dataDir, "artifacts");
  const attachmentsDir = join(dataDir, "attachments");
  const workspacesDir = join(dataDir, "bot-workspaces");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(artifactsDir, { recursive: true });
  mkdirSync(attachmentsDir, { recursive: true });
  mkdirSync(workspacesDir, { recursive: true });

  return {
    dataDir,
    dbPath: join(dataDir, "lila-v2.db"),
    tokenPath: join(dataDir, "core-token"),
    runtimeInfoPath: join(dataDir, "core-runtime.json"),
    artifactsDir,
    attachmentsDir,
    workspacesDir,
  };
}
