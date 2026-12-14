import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ModelProfileBinding,
  ModelProfileKey,
  ModelProviderConfig,
  ModelProviderKind,
  ModelProviderView,
  ModelReasoningEffort,
  ModelSettingsSnapshot,
} from "@lila/protocol";
import {
  type ModelGateway,
  resolveEnvApiKeyForKind,
  sameModelTarget,
} from "../model/gateway.js";
import { readChatGptAccount } from "../model/chatgpt.js";
import type { SecretStore } from "../secrets/secret-store.js";

interface ProviderRow {
  id: string;
  kind: ModelProviderKind;
  name: string;
  base_url: string | null;
  secret_ref: string;
}

interface ProfileRow {
  profile: ModelProfileKey;
  provider_id: string;
  model_id: string;
  temperature: number | null;
  reasoning_effort: ModelReasoningEffort | null;
}

const DEFAULT_PROVIDER_ID = "deepseek";

const DEFAULT_PROFILES: Array<{
  profile: ModelProfileKey;
  providerId: string;
  modelId: string;
}> = [
  { profile: "lead", providerId: DEFAULT_PROVIDER_ID, modelId: "deepseek-chat" },
  { profile: "worker_reasoning", providerId: DEFAULT_PROVIDER_ID, modelId: "deepseek-reasoner" },
  { profile: "worker_coding", providerId: DEFAULT_PROVIDER_ID, modelId: "deepseek-chat" },
  { profile: "utility", providerId: DEFAULT_PROVIDER_ID, modelId: "deepseek-chat" },
];

function mapProviderRow(row: ProviderRow): ModelProviderConfig {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    baseUrl: row.base_url ?? undefined,
    secretRef: row.secret_ref,
  };
}

function mapProfileRow(row: ProfileRow): ModelProfileBinding {
  return {
    profile: row.profile,
    providerId: row.provider_id,
    modelId: row.model_id,
    temperature: row.temperature ?? undefined,
    reasoningEffort: row.reasoning_effort ?? undefined,
  };
}

export class ModelSettingsRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  ensureDefaults(): void {
    const countRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM model_providers")
      .get() as unknown as { cnt: number };

    const now = new Date().toISOString();
    if (countRow.cnt === 0) {
      this.db
        .prepare(
          `INSERT INTO model_providers (id, kind, name, base_url, secret_ref, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          DEFAULT_PROVIDER_ID,
          "deepseek",
          "DeepSeek",
          "https://api.deepseek.com",
          `model:provider:${DEFAULT_PROVIDER_ID}`,
          now,
          now,
        );
    }

    const firstProvider = this.listProviders()[0];
    if (!firstProvider) return;

    for (const def of DEFAULT_PROFILES) {
      const existing = this.db
        .prepare("SELECT profile FROM model_profiles WHERE profile = ?")
        .get(def.profile) as unknown as { profile: string } | undefined;
      if (!existing) {
        const providerId =
          this.getProvider(def.providerId)?.id ?? firstProvider.id;
        this.db
          .prepare(
            `INSERT INTO model_profiles (profile, provider_id, model_id, temperature, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(def.profile, providerId, def.modelId, null, now);
      }
    }
  }

  listProviders(): ModelProviderConfig[] {
    const rows = this.db
      .prepare(
        `SELECT id, kind, name, base_url, secret_ref
         FROM model_providers
         ORDER BY created_at ASC`,
      )
      .all() as unknown as ProviderRow[];
    return rows.map(mapProviderRow);
  }

  getProvider(id: string): ModelProviderConfig | null {
    const row = this.db
      .prepare(
        `SELECT id, kind, name, base_url, secret_ref
         FROM model_providers
         WHERE id = ?`,
      )
      .get(id) as unknown as ProviderRow | undefined;
    return row ? mapProviderRow(row) : null;
  }

  listProfiles(): ModelProfileBinding[] {
    const rows = this.db
      .prepare(
        `SELECT profile, provider_id, model_id, temperature, reasoning_effort
         FROM model_profiles`,
      )
      .all() as unknown as ProfileRow[];
    const byKey = new Map(rows.map((r) => [r.profile, mapProfileRow(r)]));
    const orderedKeys: ModelProfileKey[] = [
      "lead",
      "worker_reasoning",
      "worker_coding",
      "utility",
    ];
    return orderedKeys
      .map((key) => byKey.get(key))
      .filter((item): item is ModelProfileBinding => Boolean(item));
  }

  async upsertProvider(
    input: {
      id?: string;
      kind: ModelProviderKind;
      name: string;
      baseUrl?: string;
      apiKey?: string;
    },
    secrets: SecretStore,
    gateway: ModelGateway,
  ): Promise<{ provider: ModelProviderConfig; settings: ModelSettingsSnapshot }> {
    const id = input.id?.trim() || `prov-${randomUUID().slice(0, 8)}`;
    const existing = this.getProvider(id);
    if (input.kind === "chatgpt" || existing?.kind === "chatgpt" || id.startsWith("chatgpt-")) {
      throw new Error("ChatGPT 账号必须通过浏览器登录。");
    }
    const now = new Date().toISOString();
    const normalizedBaseUrl = input.baseUrl?.trim() ? input.baseUrl.trim() : null;
    const changingTarget = existing && !sameModelTarget(existing, input.kind, input.baseUrl);
    if (changingTarget && !input.apiKey?.trim() && (await secrets.inspect(existing.secretRef)).exists) {
      throw new Error("更换服务商或服务地址后，请重新填写 API Key");
    }
    // An in-flight request may still hold the old config. Never reuse its secret reference for a new host.
    const secretRef = changingTarget || !existing
      ? "model:provider:" + randomUUID()
      : existing.secretRef;
    if (input.apiKey?.trim()) await secrets.set(secretRef, input.apiKey.trim());

    if (existing) {
      this.db
        .prepare(
          `UPDATE model_providers
           SET kind = ?, name = ?, base_url = ?, secret_ref = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(input.kind, input.name.trim(), normalizedBaseUrl, secretRef, now, id);
    } else {
      this.db
        .prepare(
          `INSERT INTO model_providers (id, kind, name, base_url, secret_ref, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, input.kind, input.name.trim(), normalizedBaseUrl, secretRef, now, now);
    }

    this.syncGateway(gateway);
    if (changingTarget) await secrets.delete(existing.secretRef);
    const provider = this.getProvider(id)!;
    const settings = await this.getSnapshot(secrets);
    return { provider, settings };
  }

  saveChatGptProvider(provider: ModelProviderConfig, gateway: ModelGateway) {
    const now = new Date().toISOString();
    this.db.prepare(
      `INSERT INTO model_providers (id, kind, name, base_url, secret_ref, created_at, updated_at)
       VALUES (?, 'chatgpt', ?, NULL, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
    ).run(provider.id, provider.name, provider.secretRef, now, now);
    this.syncGateway(gateway);
  }

  async deleteProvider(
    providerId: string,
    secrets: SecretStore,
    gateway: ModelGateway,
  ): Promise<ModelSettingsSnapshot> {
    const all = this.listProviders();
    if (all.length <= 1) {
      throw new Error("至少保留一个模型服务商配置");
    }
    const target = all.find((p) => p.id === providerId);
    if (!target) {
      throw new Error(`未找到模型服务商: ${providerId}`);
    }

    if (this.listProfiles().some((binding) => binding.providerId === providerId)) {
      throw new Error("该服务商仍在使用中，请先为相关用途选择其他服务商和模型。");
    }
    if (target.kind === "chatgpt" && (await readChatGptAccount(secrets, target.secretRef))?.session) {
      throw new Error("请先退出 ChatGPT 账号，再移除本地注册信息。");
    }
    const deleted = this.db.prepare(
      "DELETE FROM model_providers WHERE id = ? AND NOT EXISTS (SELECT 1 FROM model_profiles WHERE provider_id = ?)",
    ).run(providerId, providerId);
    if (!deleted.changes) throw new Error("该服务商仍在使用中。");
    await secrets.delete(target.secretRef);
    this.syncGateway(gateway);
    return this.getSnapshot(secrets);
  }

  async updateProfile(
    input: {
      profile: ModelProfileKey;
      providerId: string;
      modelId: string;
      temperature?: number;
      reasoningEffort?: ModelReasoningEffort | null;
    },
    secrets: SecretStore,
    gateway: ModelGateway,
  ): Promise<ModelSettingsSnapshot> {
    const provider = this.getProvider(input.providerId);
    if (!provider) {
      throw new Error(`未知模型服务商: ${input.providerId}`);
    }

    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO model_profiles (profile, provider_id, model_id, temperature, reasoning_effort, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile) DO UPDATE SET
           provider_id = excluded.provider_id,
           model_id = excluded.model_id,
           temperature = excluded.temperature,
           reasoning_effort = excluded.reasoning_effort,
           updated_at = excluded.updated_at`,
      )
      .run(
        input.profile,
        input.providerId,
        input.modelId.trim(),
        input.temperature ?? null,
        input.reasoningEffort ?? null,
        now,
      );

    this.syncGateway(gateway);
    return this.getSnapshot(secrets);
  }

  syncGateway(gateway: ModelGateway): void {
    gateway.replaceAll(this.listProviders(), this.listProfiles());
  }

  async getSnapshot(secrets: SecretStore): Promise<ModelSettingsSnapshot> {
    const providers = this.listProviders();
    const providerViews: ModelProviderView[] = await Promise.all(
      providers.map(async (provider) => {
        if (provider.kind === "chatgpt") {
          const account = await readChatGptAccount(secrets, provider.secretRef);
          return { id: provider.id, name: provider.name, kind: provider.kind, hasSecret: Boolean(account?.session) };
        }
        const inspected = await secrets.inspect(provider.secretRef);
        if (inspected.exists) {
          return {
            id: provider.id,
            kind: provider.kind,
            name: provider.name,
            baseUrl: provider.baseUrl,
            hasSecret: true,
            secretSource: inspected.source,
          };
        }
        const envKey = resolveEnvApiKeyForKind(provider.kind, provider.baseUrl);
        if (envKey) {
          return {
            id: provider.id,
            kind: provider.kind,
            name: provider.name,
            baseUrl: provider.baseUrl,
            hasSecret: true,
            secretSource: "env",
          };
        }
        return {
          id: provider.id,
          kind: provider.kind,
          name: provider.name,
          baseUrl: provider.baseUrl,
          hasSecret: false,
          secretSource: "none",
        };
      }),
    );

    return {
      providers: providerViews,
      profiles: this.listProfiles(),
    };
  }
}
