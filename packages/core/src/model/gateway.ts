import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type {
  ModelOption,
  ModelProfileBinding,
  ModelProfileKey,
  ModelProviderConfig,
  ModelProviderKind,
  ModelProviderModelsResult,
} from "@lila/protocol";
import { generateText, streamText, wrapLanguageModel, type LanguageModel } from "ai";
import type { SecretStore } from "../secrets/secret-store.js";
import { ChatGptAuth } from "./chatgpt.js";

export interface SecretResolver {
  resolve(secretRef: string): Promise<string | null>;
}

export class MissingModelSecretError extends Error {
  readonly code = "MISSING_API_KEY";
  readonly providerId: string;
  readonly providerName: string;

  constructor(providerId: string, providerName: string) {
    super(`尚未配置模型服务商「${providerName}」的 API Key，请前往「应用设置 → 模型设置」填写。`);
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
    const signal = AbortSignal.timeout(params.timeoutMs ?? 8000);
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

    const res = await fetch(url, { method: "GET", headers, signal, redirect: params.kind === "chatgpt" ? "error" : "follow" });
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
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function buildLanguageModel(params: {
  kind: ModelProviderKind;
  name: string;
  baseUrl?: string;
  apiKey: string;
  modelId: string;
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
      return wrapLanguageModel({
        model: openai.responses(params.modelId),
        middleware: {
          transformParams: async ({ params, type }) => {
            if (type !== "stream") throw new Error("ChatGPT 套餐仅支持流式请求。");
            return { ...params, providerOptions: { ...params.providerOptions, openai: {
              ...params.providerOptions?.openai, store: false,
            } } };
          },
        },
      });
    }
    case "openai": {
      const openai = createOpenAI({
        apiKey: params.apiKey,
        baseURL,
      });
      return openai(params.modelId);
    }
    case "anthropic": {
      const anthropic = createAnthropic({
        apiKey: params.apiKey,
        baseURL,
      });
      return anthropic(params.modelId);
    }
    case "google": {
      const google = createGoogleGenerativeAI({
        apiKey: params.apiKey,
        baseURL,
      });
      return google(params.modelId);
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

  constructor(secrets: SecretStore) {
    this.chatgpt = new ChatGptAuth(secrets);
    this.secrets = secrets;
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

  async resolveModel(profile: ModelProfileKey): Promise<{
    model: LanguageModel;
    binding: ModelProfileBinding;
    provider: ModelProviderConfig;
  }> {
    const binding = this.profiles.get(profile);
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

    const model = buildLanguageModel({
      kind: provider.kind,
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey,
      modelId: binding.modelId,
      planAccess: provider.kind === "chatgpt" ? () => this.chatgpt.access(provider.secretRef) : undefined,
    });

    return { model, binding, provider };
  }
}
