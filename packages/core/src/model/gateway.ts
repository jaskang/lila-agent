import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type {
  ModelProfileBinding,
  ModelProfileKey,
  ModelProviderConfig,
  ModelProviderKind,
} from "@lila/protocol";
import type { LanguageModel } from "ai";

export interface SecretResolver {
  resolve(secretRef: string): Promise<string | null>;
}

export class MissingModelSecretError extends Error {
  readonly code = "MISSING_API_KEY";
  readonly providerId: string;
  readonly providerName: string;

  constructor(providerId: string, providerName: string) {
    super(`尚未配置模型服务商「${providerName}」的 API Key，请前往「应用设置 → 模型与路由」填写。`);
    this.name = "MissingModelSecretError";
    this.providerId = providerId;
    this.providerName = providerName;
  }
}

export function resolveEnvApiKeyForKind(kind: ModelProviderKind): string | null {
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

export function defaultModelIdForKind(kind: ModelProviderKind): string {
  switch (kind) {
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

export function buildLanguageModel(params: {
  kind: ModelProviderKind;
  name: string;
  baseUrl?: string;
  apiKey: string;
  modelId: string;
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

export class ModelGateway {
  private readonly providers = new Map<string, ModelProviderConfig>();
  private readonly profiles = new Map<ModelProfileKey, ModelProfileBinding>();
  private readonly secrets: SecretResolver;

  constructor(secrets: SecretResolver) {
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
    const stored = await this.secrets.resolve(provider.secretRef);
    if (stored && stored.trim().length > 0) {
      return stored.trim();
    }
    return resolveEnvApiKeyForKind(provider.kind);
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
    });

    return { model, binding, provider };
  }
}
