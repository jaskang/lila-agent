import type { ModelProviderKind } from "@lila/protocol";

export const QUICK_PROVIDERS: Array<{
  kind: ModelProviderKind;
  label: string;
  badge?: string;
  name: string;
  baseUrl: string;
  modelId: string;
  placeholder: string;
  keyConsoleUrl?: string;
}> = [
  {
    kind: "deepseek",
    label: "DeepSeek",
    badge: "推荐",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    modelId: "deepseek-chat",
    placeholder: "粘贴 DeepSeek API Key (sk-...)",
    keyConsoleUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    kind: "openai_compatible",
    label: "兼容网关",
    name: "OpenAI 兼容网关",
    baseUrl: "https://api.siliconflow.cn/v1",
    modelId: "deepseek-ai/DeepSeek-V3",
    placeholder: "粘贴网关 API Key (sk-...)",
    keyConsoleUrl: "https://cloud.siliconflow.cn/account/ak",
  },
  {
    kind: "openai",
    label: "OpenAI API",
    name: "OpenAI API",
    baseUrl: "",
    modelId: "gpt-4o-mini",
    placeholder: "粘贴 OpenAI API Key (sk-...)",
    keyConsoleUrl: "https://platform.openai.com/api-keys",
  },
  {
    kind: "anthropic",
    label: "Claude",
    name: "Anthropic",
    baseUrl: "",
    modelId: "claude-sonnet-4-20250514",
    placeholder: "粘贴 Anthropic API Key (sk-ant-...)",
    keyConsoleUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    kind: "google",
    label: "Gemini",
    name: "Google Gemini",
    baseUrl: "",
    modelId: "gemini-2.5-flash",
    placeholder: "粘贴 Gemini API Key (AIza...)",
    keyConsoleUrl: "https://aistudio.google.com/apikey",
  },
];

export function openModelLink(url: string) {
  if (window.lila?.openExternal) void window.lila.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

export const CHATGPT_USAGE = "https://chatgpt.com/settings/usage";
