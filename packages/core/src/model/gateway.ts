import { setTimeout as delay } from "node:timers/promises";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type {
  BotModelOverride,
  ModelOption,
  ModelProfileBinding,
  ModelProfileKey,
  ModelProviderConfig,
  ModelProviderKind,
  ModelProviderModelsResult,
  ModelReasoningEffort,
  ProviderBalanceResult,
} from "@lila/protocol";
import {
  generateText,
  streamText,
  wrapLanguageModel,
  type LanguageModel,
  type LanguageModelMiddleware,
} from "ai";
import { z } from "zod";
import type { SecretStore } from "../secrets/secret-store.js";
import { ChatGptAuth } from "./chatgpt.js";

export interface ModelUsageEvent {
  profile: ModelProfileKey;
  providerId: string;
  providerName: string;
  providerKind: ModelProviderKind;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  latencyMs: number;
}

export type ModelUsageRecorder = (event: ModelUsageEvent) => void;

export interface SecretResolver {
  resolve(secretRef: string): Promise<string | null>;
}

export class MissingModelSecretError extends Error {
  readonly code = "MISSING_API_KEY";
  readonly providerId: string;
  readonly providerName: string;

  constructor(providerId: string, providerName: string) {
    super(`尚未配置模型服务商「${providerName}」的 API Key，请前往「应用设置 → 模型与 Agent」填写。`);
    this.name = "MissingModelSecretError";
    this.providerId = providerId;
    this.providerName = providerName;
  }
}

export function sameModelTarget(provider: ModelProviderConfig, kind: ModelProviderKind, baseUrl?: string) {
  return provider.kind === kind && (provider.baseUrl ?? "") === (baseUrl?.trim() ?? "");
}

export function resolveEnvApiKeyForKind(kind: ModelProviderKind, baseUrl?: string): string | null {
  if (kind === "chatgpt") return null;
  // Environment keys are intended for the provider's own endpoint.
  if (baseUrl) {
    const allowed = {
      deepseek: "https://api.deepseek.com",
      openai: "https://api.openai.com",
      anthropic: "https://api.anthropic.com",
      google: "https://generativelanguage.googleapis.com",
      openai_compatible: "",
    };
    if (!URL.canParse(baseUrl) || new URL(baseUrl).origin !== allowed[kind]) return null;
  }
  const value =
    kind === "deepseek"
      ? process.env.DEEPSEEK_API_KEY
      : kind === "openai"
        ? process.env.OPENAI_API_KEY
        : kind === "anthropic"
          ? process.env.ANTHROPIC_API_KEY
          : kind === "google"
            ? process.env.GOOGLE_GENERATIVE_AI_API_KEY
            : undefined;
  return value && value.trim().length > 0 ? value.trim() : null;
}

export function describeModelError(err: unknown) {
  if (err instanceof MissingModelSecretError) return { code: err.code, message: err.message };
  const failure = err as { statusCode?: number; lastError?: { statusCode?: number } } | null;
  const status = failure?.statusCode ?? failure?.lastError?.statusCode;
  const detail = err instanceof Error ? err.message : String(err);
  if (status === 401 || status === 403 || /unauthorized|invalid[_ ]api[_ ]key|\b401\b/i.test(detail))
    return { code: "MODEL_AUTH", message: "密钥无效或没有访问权限，请检查 API Key 和模型权限。" };
  if (status === 429)
    return { code: "MODEL_RATE_LIMIT", message: "模型服务暂时限流，请稍后重试或检查可用额度。" };
  if (/ECONN|ETIMEDOUT|ENOTFOUND|fetch failed|cannot connect|network|timed? ?out/i.test(detail))
    return { code: "MODEL_NETWORK", message: "无法连接模型服务，请检查网络和网关地址后重试。" };
  if (status && status >= 500)
    return { code: "MODEL_UNAVAILABLE", message: "模型服务暂时不可用，请稍后重试。" };
  return { code: "MODEL_EXECUTION_ERROR", message: detail };
}

export function defaultModelIdForKind(kind: ModelProviderKind): string {
  switch (kind) {
    case "chatgpt":
      throw new Error("请先选择此 ChatGPT 账号可用的模型。");
    case "deepseek":
      return "deepseek-chat";
    case "openai":
      return "gpt-4o-mini";
    case "anthropic":
      return "claude-sonnet-4-20250514";
    case "google":
      return "gemini-2.5-flash";
    case "openai_compatible":
      return "deepseek-chat";
  }
}

const NON_CHAT_MODEL_RE =
  /(?:^|[/_-])(embedding|embed|rerank|reranker|whisper|tts|dall-e|imagen|moderation|babbage|davinci|audio|realtime|transcribe|speech|sora|veo)(?:$|[/_-])/i;

function trimTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

function buildModelsEndpoint(kind: ModelProviderKind, baseUrl?: string): string | null {
  const custom = baseUrl?.trim() ? trimTrailingSlashes(baseUrl.trim()) : "";
  switch (kind) {
    case "chatgpt": return "https://api.openai.com/v1/models";
    case "deepseek": {
      const base = custom || "https://api.deepseek.com";
      return `${base}/models`;
    }
    case "openai": {
      if (!custom) return "https://api.openai.com/v1/models";
      return /\/v\d+$/.test(custom) ? `${custom}/models` : `${custom}/v1/models`;
    }
    case "openai_compatible": {
      if (!custom) return null;
      return `${custom}/models`;
    }
    case "anthropic": {
      const base = custom || "https://api.anthropic.com";
      return /\/v\d+$/.test(base) ? `${base}/models` : `${base}/v1/models`;
    }
    case "google": {
      const base = custom || "https://generativelanguage.googleapis.com/v1beta";
      return `${base}/models`;
    }
  }
}

async function extractHttpErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as {
      error?: { message?: unknown } | string;
      message?: unknown;
    };
    const msg =
      typeof body.error === "string"
        ? body.error
        : typeof body.error?.message === "string"
          ? body.error.message
          : typeof body.message === "string"
            ? body.message
            : null;
    if (msg && msg.trim()) {
      return `HTTP ${res.status}: ${msg.trim().slice(0, 120)}`;
    }
  } catch {
    // Ignore non-JSON error body
  }
  return `HTTP ${res.status}`;
}

const TRANSIENT_FETCH_CODES = new Set([
  "ECONNRESET",
  "ECONNABORTED",
  "EPIPE",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

function extractFetchCause(err: unknown): { code?: string; message?: string } {
  if (!err || typeof err !== "object") return {};
  const cause = (err as { cause?: unknown }).cause;
  if (!cause || typeof cause !== "object") return {};
  const code = typeof (cause as { code?: unknown }).code === "string"
    ? (cause as { code: string }).code
    : undefined;
  const message = typeof (cause as { message?: unknown }).message === "string"
    ? (cause as { message: string }).message
    : undefined;
  return { code, message };
}

function isTransientFetchError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "TimeoutError") return true;
  const { code, message } = extractFetchCause(err);
  if (code && TRANSIENT_FETCH_CODES.has(code)) return true;
  const combined = `${err.message} ${message ?? ""}`;
  return /ECONNRESET|ETIMEDOUT|EPIPE|UND_ERR_SOCKET|socket disconnected|TLS connection/i.test(
    combined,
  );
}

export function formatFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if (err.name === "TimeoutError" || err.name === "AbortError") {
    return "连接服务商超时，请检查网络或代理设置后重试。";
  }
  const { code, message } = extractFetchCause(err);
  if (code === "ECONNRESET" || /socket disconnected|TLS connection/i.test(message ?? "")) {
    return "网络连接被重置（TLS 握手中断），请检查网络或代理设置后重试。";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return `无法解析服务商域名（${code}），请检查网络或 DNS 设置。`;
  }
  if (code === "ECONNREFUSED") {
    return "连接被拒绝（ECONNREFUSED），请检查服务地址或本地代理端口。";
  }
  if (code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") {
    return "连接服务商超时，请检查网络或代理设置后重试。";
  }
  if (err.message === "fetch failed" && (code || message)) {
    return `网络请求失败（${code ?? message}），请检查网络或代理设置后重试。`;
  }
  return err.message;
}

async function fetchWithTransientRetry(
  url: string,
  init: Omit<RequestInit, "signal">,
  options: { timeoutMs: number; retries?: number; retryDelaysMs?: number[] },
): Promise<Response> {
  const retries = options.retries ?? 2;
  const retryDelays = options.retryDelaysMs ?? [300, 700];
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      const waitMs = retryDelays[attempt - 1] ?? 500;
      await delay(waitMs);
    }
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(options.timeoutMs),
      });
    } catch (err) {
      lastError = err;
      if (attempt < retries && isTransientFetchError(err)) {
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export async function fetchProviderModels(params: {
  kind: ModelProviderKind;
  baseUrl?: string;
  apiKey?: string | null;
  timeoutMs?: number;
}): Promise<ModelProviderModelsResult> {
  const apiKey = params.apiKey?.trim();
  const endpoint = buildModelsEndpoint(params.kind, params.baseUrl);

  if (!endpoint) {
    return { models: [], error: "请先填写 Base URL 后再获取模型列表" };
  }
  if (!apiKey) {
    return { models: [], error: "请先配置 API Key 后再获取模型列表" };
  }

  try {
    let url = endpoint;
    const headers: Record<string, string> = { Accept: "application/json" };

    if (params.kind === "anthropic") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
    } else if (params.kind === "google") {
      const sep = url.includes("?") ? "&" : "?";
      url = `${url}${sep}key=${encodeURIComponent(apiKey)}`;
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetchWithTransientRetry(
      url,
      {
        method: "GET",
        headers,
        redirect: params.kind === "chatgpt" ? "error" : "follow",
      },
      { timeoutMs: params.timeoutMs ?? 10000, retries: 2 },
    );
    if (!res.ok) {
      if (params.kind === "chatgpt") {
        return { models: [], error: res.status === 429 ? "ChatGPT 用量受限，请检查套餐用量。" :
          res.status === 401 || res.status === 403 ? "无法访问模型列表，请重新授权 ChatGPT。" :
          `获取 ChatGPT 模型失败（HTTP ${res.status}），请重试。` };
      }
      return {
        models: [],
        error: await extractHttpErrorMessage(res),
      };
    }

    const payload = (await res.json()) as {
      data?: Array<{ id?: unknown; display_name?: unknown; name?: unknown }>;
      models?: Array<{
        id?: unknown;
        name?: unknown;
        displayName?: unknown;
        visibility?: unknown;
        slug?: unknown;
        display_name?: unknown;
        supportedGenerationMethods?: unknown;
      }>;
    };

    if (params.kind === "chatgpt") {
      const models = (payload.models ?? []).flatMap((m) =>
        m.visibility === "list" && typeof m.slug === "string" && m.slug
          ? [{ id: m.slug, label: typeof m.display_name === "string" ? m.display_name : undefined }]
          : []);
      return models.length ? { models } : { models, error: "当前 ChatGPT 账号没有可选模型，请检查套餐授权。" };
    }
    const allCollected = new Map<string, ModelOption>();
    const chatCollected = new Map<string, ModelOption>();

    if (params.kind === "google" && Array.isArray(payload.models)) {
      for (const item of payload.models) {
        const methods = Array.isArray(item.supportedGenerationMethods)
          ? item.supportedGenerationMethods
          : null;
        if (methods && !methods.includes("generateContent")) continue;
        const rawName = typeof item.name === "string" ? item.name.trim() : "";
        const id = rawName.replace(/^models\//, "");
        if (!id) continue;
        const label =
          typeof item.displayName === "string" && item.displayName.trim()
            ? item.displayName.trim()
            : undefined;
        const opt: ModelOption = { id, label };
        allCollected.set(id, opt);
        if (!NON_CHAT_MODEL_RE.test(id)) {
          chatCollected.set(id, opt);
        }
      }
    } else {
      const rows = Array.isArray(payload.data)
        ? payload.data
        : Array.isArray(payload.models)
          ? payload.models
          : [];
      for (const item of rows) {
        const rawId =
          typeof item.id === "string"
            ? item.id
            : typeof item.name === "string"
              ? item.name
              : "";
        const id = rawId.trim();
        if (!id) continue;
        const label =
          "display_name" in item &&
          typeof item.display_name === "string" &&
          item.display_name.trim()
            ? item.display_name.trim()
            : undefined;
        const opt: ModelOption = { id, label };
        allCollected.set(id, opt);
        if (!NON_CHAT_MODEL_RE.test(id)) {
          chatCollected.set(id, opt);
        }
      }
    }

    const sourceMap = chatCollected.size > 0 ? chatCollected : allCollected;
    if (sourceMap.size === 0) {
      return { models: [], error: "服务商未返回任何可用模型" };
    }

    const models = Array.from(sourceMap.values()).sort((a, b) =>
      a.id.localeCompare(b.id),
    );

    return { models };
  } catch (err) {
    return {
      models: [],
      error: formatFetchError(err),
    };
  }
}

const deepSeekBalanceSchema = z.object({
  is_available: z.boolean(),
  balance_infos: z
    .array(
      z.object({
        currency: z.string(),
        total_balance: z.string(),
        granted_balance: z.string().optional(),
        topped_up_balance: z.string().optional(),
      }),
    )
    .default([]),
});

export async function fetchProviderBalance(params: {
  kind: ModelProviderKind;
  baseUrl?: string;
  apiKey?: string | null;
  timeoutMs?: number;
}): Promise<ProviderBalanceResult> {
  if (params.kind !== "deepseek") {
    return { status: "unsupported" };
  }

  const custom = params.baseUrl?.trim() ? trimTrailingSlashes(params.baseUrl.trim()) : "";
  if (custom) {
    if (!URL.canParse(custom) || new URL(custom).origin !== "https://api.deepseek.com") {
      return { status: "unsupported" };
    }
  }

  const apiKey = params.apiKey?.trim();
  if (!apiKey) {
    return { status: "missing_key" };
  }

  try {
    const res = await fetchWithTransientRetry(
      "https://api.deepseek.com/user/balance",
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
      },
      { timeoutMs: params.timeoutMs ?? 10000, retries: 1 },
    );

    if (!res.ok) {
      return {
        status: "unavailable",
        error: await extractHttpErrorMessage(res),
      };
    }

    const parsed = deepSeekBalanceSchema.parse(await res.json());
    return {
      status: "ok",
      isAvailable: parsed.is_available,
      balances: parsed.balance_infos.map((info) => ({
        currency: info.currency,
        totalBalance: info.total_balance,
        grantedBalance: info.granted_balance,
        toppedUpBalance: info.topped_up_balance,
      })),
      updatedAt: Date.now(),
    };
  } catch (err) {
    return {
      status: "unavailable",
      error: formatFetchError(err),
    };
  }
}

function extractTokenCounts(usage: {
  inputTokens?: {
    total?: number;
    noCache?: number;
    cacheRead?: number;
    cacheWrite?: number;
  };
  outputTokens?: {
    total?: number;
    text?: number;
    reasoning?: number;
  };
}): {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
} {
  const cacheRead = usage.inputTokens?.cacheRead ?? 0;
  const cacheWrite = usage.inputTokens?.cacheWrite ?? 0;
  const inputTokens =
    usage.inputTokens?.total ??
    (usage.inputTokens?.noCache ?? 0) + cacheRead + cacheWrite;
  const outputTokens =
    usage.outputTokens?.total ??
    (usage.outputTokens?.text ?? 0) + (usage.outputTokens?.reasoning ?? 0);
  return {
    inputTokens: Math.max(0, Math.round(inputTokens)),
    outputTokens: Math.max(0, Math.round(outputTokens)),
    cachedInputTokens: Math.max(0, Math.round(cacheRead)),
    totalTokens: Math.max(0, Math.round(inputTokens + outputTokens)),
  };
}

export function createUsageTrackingMiddleware(
  meta: {
    profile: ModelProfileKey;
    providerId: string;
    providerName: string;
    providerKind: ModelProviderKind;
    modelId: string;
  },
  onUsage: ModelUsageRecorder,
): LanguageModelMiddleware {
  const emit = (
    usage: Parameters<typeof extractTokenCounts>[0] | undefined,
    latencyMs: number,
  ) => {
    if (!usage) return;
    try {
      const counts = extractTokenCounts(usage);
      onUsage({
        ...meta,
        ...counts,
        latencyMs: Math.max(0, Math.round(latencyMs)),
      });
    } catch {
      // Usage recording must never break model inference
    }
  };

  return {
    wrapGenerate: async ({ doGenerate }) => {
      const startedAt = Date.now();
      const result = await doGenerate();
      emit(result.usage, Date.now() - startedAt);
      return result;
    },
    wrapStream: async ({ doStream }) => {
      const startedAt = Date.now();
      const result = await doStream();
      let recorded = false;
      const transform = new TransformStream({
        transform(chunk, controller) {
          if (chunk.type === "finish" && !recorded) {
            recorded = true;
            emit(chunk.usage, Date.now() - startedAt);
          }
          controller.enqueue(chunk);
        },
      });
      return {
        ...result,
        stream: result.stream.pipeThrough(transform),
      };
    },
  };
}

function mapAnthropicThinkingBudget(effort: ModelReasoningEffort): number | null {
  switch (effort) {
    case "none":
      return null;
    case "low":
      return 2048;
    case "medium":
      return 6144;
    case "high":
      return 12288;
    case "xhigh":
      return 20480;
  }
}

function mapGoogleThinkingBudget(effort: ModelReasoningEffort): number {
  switch (effort) {
    case "none":
      return 0;
    case "low":
      return 2048;
    case "medium":
      return 8192;
    case "high":
      return 16384;
    case "xhigh":
      return 24576;
  }
}

export function buildLanguageModel(params: {
  kind: ModelProviderKind;
  name: string;
  baseUrl?: string;
  apiKey: string;
  modelId: string;
  reasoningEffort?: ModelReasoningEffort;
  planAccess?: () => Promise<string>;
}): LanguageModel {
  const baseURL = params.baseUrl?.trim() ? params.baseUrl.trim() : undefined;

  switch (params.kind) {
    case "deepseek": {
      const deepseek = createDeepSeek({
        apiKey: params.apiKey,
        baseURL,
      });
      return deepseek(params.modelId);
    }
    case "openai_compatible": {
      if (!baseURL) {
        throw new Error(`Provider "${params.name}" requires baseUrl`);
      }
      const compat = createOpenAICompatible({
        name: params.name,
        apiKey: params.apiKey,
        baseURL,
      });
      return compat.chatModel(params.modelId);
    }
    case "chatgpt": {
      const openai = createOpenAI({
        apiKey: params.apiKey, baseURL: "https://api.openai.com/v1",
        fetch: async (url, init) => {
          if (String(url) !== "https://api.openai.com/v1/responses") throw new Error("ChatGPT 仅支持官方 Responses API。");
          // A tool loop may outlive a token or the user may sign out between steps.
          const headers = new Headers(init?.headers);
          if (params.planAccess) headers.set("Authorization", `Bearer ${await params.planAccess()}`);
          const response = await fetch(url, { ...init, headers, redirect: "error" });
          if (response.status === 429) throw new Error("ChatGPT 用量受限，请在 ChatGPT 设置中管理用量或稍后重试。");
          if (response.status === 401 || response.status === 403) throw new Error("ChatGPT 授权失效或模型不可用，请重新登录或更换模型。");
          return response;
        },
      });
      const effort = params.reasoningEffort;
      return wrapLanguageModel({
        model: openai.responses(params.modelId),
        middleware: {
          transformParams: async ({ params: callParams, type }) => {
            if (type !== "stream") throw new Error("ChatGPT 套餐仅支持流式请求。");
            return {
              ...callParams,
              providerOptions: {
                ...callParams.providerOptions,
                openai: {
                  ...callParams.providerOptions?.openai,
                  store: false,
                  ...(effort ? { reasoningEffort: effort } : {}),
                },
              },
            };
          },
        },
      });
    }
    case "openai": {
      const openai = createOpenAI({
        apiKey: params.apiKey,
        baseURL,
      });
      const baseModel = openai(params.modelId);
      const effort = params.reasoningEffort;
      if (!effort) return baseModel;
      return wrapLanguageModel({
        model: baseModel,
        middleware: {
          transformParams: async ({ params: callParams }) => ({
            ...callParams,
            providerOptions: {
              ...callParams.providerOptions,
              openai: {
                ...callParams.providerOptions?.openai,
                reasoningEffort: effort,
              },
            },
          }),
        },
      });
    }
    case "anthropic": {
      const anthropic = createAnthropic({
        apiKey: params.apiKey,
        baseURL,
      });
      const baseModel = anthropic(params.modelId);
      const effort = params.reasoningEffort;
      if (!effort) return baseModel;
      const budgetTokens = mapAnthropicThinkingBudget(effort);
      return wrapLanguageModel({
        model: baseModel,
        middleware: {
          transformParams: async ({ params: callParams }) => ({
            ...callParams,
            providerOptions: {
              ...callParams.providerOptions,
              anthropic: {
                ...callParams.providerOptions?.anthropic,
                thinking:
                  budgetTokens === null
                    ? { type: "disabled" }
                    : { type: "enabled", budgetTokens },
              },
            },
          }),
        },
      });
    }
    case "google": {
      const google = createGoogleGenerativeAI({
        apiKey: params.apiKey,
        baseURL,
      });
      const baseModel = google(params.modelId);
      const effort = params.reasoningEffort;
      if (!effort) return baseModel;
      const thinkingBudget = mapGoogleThinkingBudget(effort);
      return wrapLanguageModel({
        model: baseModel,
        middleware: {
          transformParams: async ({ params: callParams }) => ({
            ...callParams,
            providerOptions: {
              ...callParams.providerOptions,
              google: {
                ...callParams.providerOptions?.google,
                thinkingConfig: {
                  thinkingBudget,
                },
              },
            },
          }),
        },
      });
    }
  }
}

// The plan endpoint only accepts streaming requests, including connection tests and summaries.
export async function generateModelText(kind: ModelProviderKind, options: {
  model: LanguageModel; prompt: string; system?: string; temperature?: number;
  abortSignal?: AbortSignal; maxOutputTokens?: number;
}): Promise<{ text: string }> {
  if (kind !== "chatgpt") return generateText(options);
  const result = streamText({ ...options, temperature: undefined, maxRetries: 0, onError: () => {} });
  let text = "";
  for await (const part of result.fullStream) {
    if (part.type === "error") throw part.error;
    if (part.type === "text-delta") text += part.text;
  }
  if (!text.trim()) throw new Error("ChatGPT 未返回有效内容，请检查所选模型。");
  return { text };
}

export class ModelGateway {
  readonly chatgpt: ChatGptAuth;
  private readonly providers = new Map<string, ModelProviderConfig>();
  private readonly profiles = new Map<ModelProfileKey, ModelProfileBinding>();
  private readonly secrets: SecretResolver;
  private usageRecorder?: ModelUsageRecorder;

  constructor(secrets: SecretStore, options?: { onUsage?: ModelUsageRecorder }) {
    this.chatgpt = new ChatGptAuth(secrets);
    this.secrets = secrets;
    this.usageRecorder = options?.onUsage;
  }

  setUsageRecorder(recorder?: ModelUsageRecorder): void {
    this.usageRecorder = recorder;
  }

  replaceAll(providers: ModelProviderConfig[], profiles: ModelProfileBinding[]): void {
    this.providers.clear();
    this.profiles.clear();
    for (const provider of providers) {
      this.providers.set(provider.id, provider);
    }
    for (const profile of profiles) {
      this.profiles.set(profile.profile, profile);
    }
  }

  registerProvider(provider: ModelProviderConfig): void {
    this.providers.set(provider.id, provider);
  }

  bindProfile(binding: ModelProfileBinding): void {
    this.profiles.set(binding.profile, binding);
  }

  getProvider(providerId: string): ModelProviderConfig | undefined {
    return this.providers.get(providerId);
  }

  getProfileBinding(profile: ModelProfileKey): ModelProfileBinding | undefined {
    return this.profiles.get(profile);
  }

  async resolveApiKey(provider: ModelProviderConfig): Promise<string | null> {
    if (provider.kind === "chatgpt") return this.chatgpt.access(provider.secretRef);
    const stored = await this.secrets.resolve(provider.secretRef);
    if (stored && stored.trim().length > 0) {
      return stored.trim();
    }
    return resolveEnvApiKeyForKind(provider.kind, provider.baseUrl);
  }

  async resolveUtilityModel() {
    try {
      return await this.resolveModel("utility");
    } catch (error) {
      // Never use a subscription implicitly, or switch to paid API usage after a failed subscription.
      for (const profile of ["utility", "lead"] as const) {
        const binding = this.profiles.get(profile);
        if (binding && this.providers.get(binding.providerId)?.kind === "chatgpt") throw error;
      }
      return this.resolveModel("lead");
    }
  }

  async resolveModel(
    profile: ModelProfileKey,
    override?: BotModelOverride | null,
  ): Promise<{
    model: LanguageModel;
    binding: ModelProfileBinding;
    provider: ModelProviderConfig;
  }> {
    const profileBinding = this.profiles.get(profile);
    const binding: ModelProfileBinding | undefined =
      override?.providerId && override?.modelId
        ? {
            profile,
            providerId: override.providerId,
            modelId: override.modelId,
            temperature: profileBinding?.temperature,
            reasoningEffort: override.reasoningEffort,
          }
        : profileBinding;
    if (!binding) {
      throw new Error(`No model profile configured for "${profile}"`);
    }

    const provider = this.providers.get(binding.providerId);
    if (!provider) {
      throw new Error(`Unknown model provider "${binding.providerId}"`);
    }

    const apiKey = await this.resolveApiKey(provider);
    if (!apiKey) {
      throw new MissingModelSecretError(provider.id, provider.name);
    }

    const rawModel = buildLanguageModel({
      kind: provider.kind,
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey,
      modelId: binding.modelId,
      reasoningEffort: binding.reasoningEffort,
      planAccess: provider.kind === "chatgpt" ? () => this.chatgpt.access(provider.secretRef) : undefined,
    });

    const model =
      this.usageRecorder && typeof rawModel !== "string"
        ? wrapLanguageModel({
            model: rawModel,
            middleware: createUsageTrackingMiddleware(
              {
                profile,
                providerId: provider.id,
                providerName: provider.name,
                providerKind: provider.kind,
                modelId: binding.modelId,
              },
              this.usageRecorder,
            ),
          })
        : rawModel;

    return { model, binding, provider };
  }
}
