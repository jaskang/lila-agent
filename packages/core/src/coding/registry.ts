import type {
  BotExecutorConfig,
  CodingExecutorKind,
  CodingExecutorStatus,
} from "@lila/protocol";
import type { ModelGateway } from "../model/gateway.js";
import { AgyAcpExecutor } from "./agy-acp-executor.js";
import { CodexAppServerExecutor } from "./codex-app-server-executor.js";
import { checkGhCliAvailable } from "./command-guard.js";
import type { CodingExecutor } from "./executor.js";
import { PiCodingExecutor } from "./pi-coding-executor.js";

export class CodingExecutorRegistry {
  private readonly executors = new Map<CodingExecutorKind, CodingExecutor>();

  constructor(gateway: ModelGateway, overrides?: Partial<Record<CodingExecutorKind, CodingExecutor>>) {
    this.executors.set("pi_coding", overrides?.pi_coding ?? new PiCodingExecutor(gateway));
    this.executors.set("agy_acp", overrides?.agy_acp ?? new AgyAcpExecutor());
    this.executors.set(
      "codex_app_server",
      overrides?.codex_app_server ?? new CodexAppServerExecutor(),
    );
  }

  get(kind: CodingExecutorKind): CodingExecutor {
    const executor = this.executors.get(kind);
    if (!executor) {
      throw new Error(`Unsupported coding executor: ${kind}`);
    }
    return executor;
  }

  async checkAllAvailability(
    configs?: Partial<Record<CodingExecutorKind, BotExecutorConfig>>,
  ): Promise<CodingExecutorStatus[]> {
    const ghCliAvailable = await checkGhCliAvailable();
    const kinds: CodingExecutorKind[] = ["pi_coding", "agy_acp", "codex_app_server"];

    return Promise.all(
      kinds.map(async (kind) => {
        const exec = this.executors.get(kind)!;
        const availability = exec.checkAvailability
          ? await exec.checkAvailability(configs?.[kind])
          : { available: true };
        return {
          kind,
          available: availability.available,
          authenticated: availability.authenticated,
          version: availability.version,
          binaryPath: availability.binaryPath,
          reason: availability.reason,
          ghCliAvailable: kind === "pi_coding" ? ghCliAvailable : undefined,
          availableModels: availability.availableModels,
          availableModes: availability.availableModes,
          availableThoughtLevels: availability.availableThoughtLevels,
        };
      }),
    );
  }
}
