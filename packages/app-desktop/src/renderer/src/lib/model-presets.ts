import type {
  ModelProviderKind,
  ModelProviderView,
  ModelReasoningEffort,
} from "@lila/protocol";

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

export const PROVIDER_USAGE_URLS: Partial<Record<ModelProviderKind, { label: string; url: string }>> = {
  chatgpt: { label: "管理用量", url: "https://chatgpt.com/settings/usage" },
  deepseek: { label: "充值与用量", url: "https://platform.deepseek.com/usage" },
  openai: { label: "查看账单", url: "https://platform.openai.com/usage" },
  anthropic: { label: "查看账单", url: "https://console.anthropic.com/settings/billing" },
  google: { label: "查看配额", url: "https://aistudio.google.com/usage" },
};

export function formatProviderDisplay(provider: Pick<ModelProviderView, "kind" | "name" | "baseUrl">): {
  title: string;
  subtitle: string;
} {
  if (provider.kind === "chatgpt") {
    const parts = provider.name
      .split(" · ")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 1 && parts[0]?.toLowerCase() === "chatgpt") {
      return {
        title: "ChatGPT 套餐",
        subtitle: parts.slice(1).join(" · "),
      };
    }
    return {
      title: provider.name || "ChatGPT 套餐",
      subtitle: "ChatGPT 订阅账号",
    };
  }

  const host = provider.baseUrl?.trim()
    ? provider.baseUrl.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "")
    : "官方接口";
  return {
    title: provider.name,
    subtitle: host,
  };
}

export function openModelLink(url: string) {
  if (window.lila?.openExternal) void window.lila.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

export const CHATGPT_USAGE = "https://chatgpt.com/settings/usage";

export const REASONING_EFFORT_LABELS: Record<ModelReasoningEffort, string> = {
  none: "关闭",
  low: "低",
  medium: "中",
  high: "高",
  xhigh: "极高",
};

export function supportsReasoningEffort(kind: ModelProviderKind): boolean {
  return (
    kind === "chatgpt" ||
    kind === "openai" ||
    kind === "anthropic" ||
    kind === "google"
  );
}

export function getReasoningEffortOptions(
  kind: ModelProviderKind,
): Array<{ value: "" | ModelReasoningEffort; label: string }> {
  if (kind === "chatgpt" || kind === "openai") {
    return [
      { value: "", label: "默认" },
      { value: "low", label: "低" },
      { value: "medium", label: "中" },
      { value: "high", label: "高" },
      { value: "xhigh", label: "极高" },
    ];
  }
  if (kind === "anthropic" || kind === "google") {
    return [
      { value: "", label: "默认" },
      { value: "none", label: "关闭" },
      { value: "low", label: "低" },
      { value: "medium", label: "中" },
      { value: "high", label: "高" },
    ];
  }
  return [];
}
