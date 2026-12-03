import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { ModelProfileBinding, ModelProfileKey, ModelProviderConfig } from "@lila/protocol";
import type { LanguageModel } from "ai";

export interface SecretResolver {
  resolve(secretRef: string): Promise<string | null>;
}

export class ModelGateway {
  private readonly providers = new Map<string, ModelProviderConfig>();
  private readonly profiles = new Map<ModelProfileKey, ModelProfileBinding>();
  private readonly secrets: SecretResolver;

  constructor(secrets: SecretResolver) {
    this.secrets = secrets;
  }

  registerProvider(provider: ModelProviderConfig): void {
    this.providers.set(provider.id, provider);
  }

  bindProfile(binding: ModelProfileBinding): void {
    this.profiles.set(binding.profile, binding);
  }

  async resolveModel(profile: ModelProfileKey): Promise<LanguageModel> {
    const binding = this.profiles.get(profile);
    if (!binding) {
      throw new Error(`No model profile configured for "${profile}"`);
    }

    const provider = this.providers.get(binding.providerId);
    if (!provider) {
      throw new Error(`Unknown model provider "${binding.providerId}"`);
    }

    const apiKey = await this.secrets.resolve(provider.secretRef);
    if (!apiKey) {
      throw new Error(`Missing API key for provider "${provider.name}"`);
    }

    switch (provider.kind) {
      case "deepseek": {
        const deepseek = createDeepSeek({
          apiKey,
          baseURL: provider.baseUrl,
        });
        return deepseek(binding.modelId);
      }
      case "openai_compatible": {
        if (!provider.baseUrl) {
          throw new Error(`Provider "${provider.name}" requires baseUrl`);
        }
        const compat = createOpenAICompatible({
          name: provider.name,
          apiKey,
          baseURL: provider.baseUrl,
        });
        return compat.chatModel(binding.modelId);
      }
      case "openai": {
        const openai = createOpenAI({
          apiKey,
          baseURL: provider.baseUrl,
        });
        return openai(binding.modelId);
      }
      case "anthropic": {
        const anthropic = createAnthropic({
          apiKey,
          baseURL: provider.baseUrl,
        });
        return anthropic(binding.modelId);
      }
      case "google": {
        const google = createGoogleGenerativeAI({
          apiKey,
          baseURL: provider.baseUrl,
        });
        return google(binding.modelId);
      }
    }
  }
}
