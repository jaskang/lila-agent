import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  ModelProfileKey,
  ModelProviderKind,
  ModelUsageByProfile,
  ModelUsageByProvider,
  ModelUsageDailyPoint,
  ModelUsageRange,
  ModelUsageSummary,
  ModelUsageTotals,
} from "@lila/protocol";

export interface ModelUsageRecordInput {
  profile: ModelProfileKey;
  providerId: string;
  providerName: string;
  providerKind: ModelProviderKind;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  totalTokens?: number;
  latencyMs?: number;
  createdAt?: string;
}

interface UsageLogRow {
  profile: ModelProfileKey;
  provider_id: string;
  provider_name: string;
  provider_kind: ModelProviderKind;
  model_id: string;
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  total_tokens: number;
  latency_ms: number;
  created_at: string;
}

function clampNonNegativeInt(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value);
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

function daysForRange(range: ModelUsageRange): number {
  if (range === "today") return 1;
  if (range === "7d") return 7;
  return 30;
}

export class ModelUsageRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  record(input: ModelUsageRecordInput): void {
    const inputTokens = clampNonNegativeInt(input.inputTokens);
    const outputTokens = clampNonNegativeInt(input.outputTokens);
    const cachedInputTokens = clampNonNegativeInt(input.cachedInputTokens);
    const totalTokens =
      typeof input.totalTokens === "number" && Number.isFinite(input.totalTokens) && input.totalTokens > 0
        ? Math.round(input.totalTokens)
        : inputTokens + outputTokens;
    const latencyMs = clampNonNegativeInt(input.latencyMs);
    const createdAt = input.createdAt ?? new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO model_usage_logs (
          id, profile, provider_id, provider_name, provider_kind, model_id,
          input_tokens, output_tokens, cached_input_tokens, total_tokens,
          latency_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        input.profile,
        input.providerId,
        input.providerName,
        input.providerKind,
        input.modelId,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        totalTokens,
        latencyMs,
        createdAt,
      );
  }

  getSummary(range: ModelUsageRange, now = new Date()): ModelUsageSummary {
    const totalDays = daysForRange(range);
    const todayStart = startOfLocalDay(now);
    const startDate = new Date(todayStart);
    startDate.setDate(startDate.getDate() - (totalDays - 1));
    const sinceIso = startDate.toISOString();

    const rows = this.db
      .prepare(
        `SELECT profile, provider_id, provider_name, provider_kind, model_id,
                input_tokens, output_tokens, cached_input_tokens, total_tokens,
                latency_ms, created_at
         FROM model_usage_logs
         WHERE created_at >= ?
         ORDER BY created_at ASC`,
      )
      .all(sinceIso) as unknown as UsageLogRow[];

    const dailyMap = new Map<string, ModelUsageDailyPoint>();
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      const key = formatLocalDate(d);
      dailyMap.set(key, {
        date: key,
        inputTokens: 0,
        outputTokens: 0,
        cachedInputTokens: 0,
        totalTokens: 0,
        requests: 0,
      });
    }

    let totalInput = 0;
    let totalOutput = 0;
    let totalCached = 0;
    let totalTokens = 0;
    let totalLatency = 0;
    let totalRequests = 0;

    type ProviderAcc = {
      providerId: string;
      providerName: string;
      providerKind: ModelProviderKind;
      modelId: string;
      inputTokens: number;
      outputTokens: number;
      cachedInputTokens: number;
      totalTokens: number;
      requests: number;
      latencySum: number;
    };
    const providerMap = new Map<string, ProviderAcc>();

    type ProfileAcc = {
      profile: ModelProfileKey;
      inputTokens: number;
      outputTokens: number;
      cachedInputTokens: number;
      totalTokens: number;
      requests: number;
      latencySum: number;
    };
    const profileMap = new Map<ModelProfileKey, ProfileAcc>();

    for (const row of rows) {
      const parsed = new Date(row.created_at);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() < startDate.getTime()) continue;

      const input = clampNonNegativeInt(row.input_tokens);
      const output = clampNonNegativeInt(row.output_tokens);
      const cached = clampNonNegativeInt(row.cached_input_tokens);
      const total = clampNonNegativeInt(row.total_tokens) || input + output;
      const latency = clampNonNegativeInt(row.latency_ms);

      totalInput += input;
      totalOutput += output;
      totalCached += cached;
      totalTokens += total;
      totalLatency += latency;
      totalRequests += 1;

      const dateKey = formatLocalDate(parsed);
      const dayBucket = dailyMap.get(dateKey);
      if (dayBucket) {
        dayBucket.inputTokens += input;
        dayBucket.outputTokens += output;
        dayBucket.cachedInputTokens += cached;
        dayBucket.totalTokens += total;
        dayBucket.requests += 1;
      }

      const providerKey = `${row.provider_id}::${row.model_id}`;
      let pAcc = providerMap.get(providerKey);
      if (!pAcc) {
        pAcc = {
          providerId: row.provider_id,
          providerName: row.provider_name,
          providerKind: row.provider_kind,
          modelId: row.model_id,
          inputTokens: 0,
          outputTokens: 0,
          cachedInputTokens: 0,
          totalTokens: 0,
          requests: 0,
          latencySum: 0,
        };
        providerMap.set(providerKey, pAcc);
      }
      // Always reflect latest provider display name if it was renamed
      pAcc.providerName = row.provider_name;
      pAcc.inputTokens += input;
      pAcc.outputTokens += output;
      pAcc.cachedInputTokens += cached;
      pAcc.totalTokens += total;
      pAcc.requests += 1;
      pAcc.latencySum += latency;

      let profAcc = profileMap.get(row.profile);
      if (!profAcc) {
        profAcc = {
          profile: row.profile,
          inputTokens: 0,
          outputTokens: 0,
          cachedInputTokens: 0,
          totalTokens: 0,
          requests: 0,
          latencySum: 0,
        };
        profileMap.set(row.profile, profAcc);
      }
      profAcc.inputTokens += input;
      profAcc.outputTokens += output;
      profAcc.cachedInputTokens += cached;
      profAcc.totalTokens += total;
      profAcc.requests += 1;
      profAcc.latencySum += latency;
    }

    const totals: ModelUsageTotals = {
      inputTokens: totalInput,
      outputTokens: totalOutput,
      cachedInputTokens: totalCached,
      totalTokens,
      requests: totalRequests,
      avgLatencyMs: totalRequests > 0 ? Math.round(totalLatency / totalRequests) : 0,
    };

    const byProvider: ModelUsageByProvider[] = Array.from(providerMap.values())
      .map(({ latencySum, ...rest }) => ({
        ...rest,
        avgLatencyMs: rest.requests > 0 ? Math.round(latencySum / rest.requests) : 0,
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests);

    const byProfile: ModelUsageByProfile[] = Array.from(profileMap.values())
      .map(({ latencySum, ...rest }) => ({
        ...rest,
        avgLatencyMs: rest.requests > 0 ? Math.round(latencySum / rest.requests) : 0,
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests);

    return {
      range,
      since: sinceIso,
      updatedAt: now.getTime(),
      totals,
      daily: Array.from(dailyMap.values()),
      byProvider,
      byProfile,
    };
  }
}

export function createEmptyUsageSummary(range: ModelUsageRange, now = new Date()): ModelUsageSummary {
  const totalDays = daysForRange(range);
  const startDate = startOfLocalDay(now);
  startDate.setDate(startDate.getDate() - (totalDays - 1));
  const daily: ModelUsageDailyPoint[] = [];
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    daily.push({
      date: formatLocalDate(d),
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      totalTokens: 0,
      requests: 0,
    });
  }
  return {
    range,
    since: startDate.toISOString(),
    updatedAt: now.getTime(),
    totals: {
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      totalTokens: 0,
      requests: 0,
      avgLatencyMs: 0,
    },
    daily,
    byProvider: [],
    byProfile: [],
  };
}
