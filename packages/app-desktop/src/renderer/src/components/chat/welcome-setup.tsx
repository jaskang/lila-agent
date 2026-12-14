import type { ModelProviderKind } from "@lila/protocol";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  SparklesIcon,
} from "lucide-react";
import { useState } from "react";
import { ModelIdCombobox } from "@/components/overlays/model-id-combobox";
import { PasswordInput } from "@/components/overlays/password-input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";

const QUICK_PROVIDERS: Array<{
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
    label: "OpenAI",
    name: "OpenAI",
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

export function WelcomeSetup() {
  const quickSetupModelProvider = useWorkspaceStore(
    (s) => s.quickSetupModelProvider,
  );
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);

  const [selectedKind, setSelectedKind] = useState<ModelProviderKind>("deepseek");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://api.siliconflow.cn/v1");
  const [modelId, setModelId] = useState("deepseek-ai/DeepSeek-V3");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preset =
    QUICK_PROVIDERS.find((p) => p.kind === selectedKind) ?? QUICK_PROVIDERS[0]!;
  const isCustomGateway = selectedKind === "openai_compatible";
  const canSubmit =
    apiKey.trim().length > 0 &&
    (!isCustomGateway || (baseUrl.trim().length > 0 && modelId.trim().length > 0));

  const openExternal = (url: string) => {
    if (window.lila?.openExternal) {
      void window.lila.openExternal(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const submit = async (skipTest = false) => {
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    setError(null);
    const res = await quickSetupModelProvider({
      kind: selectedKind,
      name: preset.name,
      baseUrl: isCustomGateway ? baseUrl.trim() : preset.baseUrl || undefined,
      apiKey: apiKey.trim(),
      modelId: isCustomGateway ? modelId.trim() : preset.modelId,
      skipTest,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || "连接失败，请检查 API Key 或网络配置");
    }
  };

  return (
    <div className="mx-auto my-8 flex w-full max-w-[540px] flex-col gap-5 rounded-2xl bg-surface p-6">
      <div className="flex items-start gap-3.5">
        <Avatar className="size-10 shrink-0">
          <AvatarFallback className="bg-primary text-sm font-semibold text-primary-foreground">
            L
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            你好，我是你的桌面助理 Lila
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            这里不需要反复新建聊天：我会在同一个空间里长期记住你的事情、帮你打理邮件与项目，重要操作发出前都会先给你确认。
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
        className="flex flex-col gap-4 rounded-xl bg-background p-4 ring-1 ring-border"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <SparklesIcon className="size-3.5 text-muted-foreground" />
            第一步：接入一个 AI 模型即可开始对话
          </span>
          <span className="text-xs text-muted-foreground">
            密钥加密保存在本机
          </span>
        </div>

        {/* Provider pill selector */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROVIDERS.map((p) => {
            const active = selectedKind === p.kind;
            return (
              <button
                key={p.kind}
                disabled={submitting}
                aria-pressed={active}
                type="button"
                onClick={() => {
                  if (p.kind !== selectedKind) setApiKey("");
                  setSelectedKind(p.kind);
                  setError(null);
                }}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <span>{p.label}</span>
                {p.badge && !active && (
                  <span className="text-xs text-info-foreground">{p.badge}</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3">
          {isCustomGateway && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="welcome-base-url" className="text-xs">
                  接口地址（修改后需重填密钥）
                </Label>
                <Input
                  id="welcome-base-url"
                  value={baseUrl}
                  disabled={submitting}
                  onChange={(e) => {
                    setBaseUrl(e.target.value);
                    setApiKey("");
                    setError(null);
                  }}
                  placeholder="https://api.siliconflow.cn/v1"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="welcome-model-id" className="text-xs">
                  模型名称（Model ID）
                </Label>
                <ModelIdCombobox
                  id="welcome-model-id"
                  value={modelId}
                  kind="openai_compatible"
                  baseUrl={baseUrl}
                  apiKey={apiKey}
                  disabled={submitting}
                  onChange={(id) => { setModelId(id); setError(null); }}
                  placeholder="选择或输入模型 ID"
                  className="w-full"
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="welcome-api-key" className="text-xs">
                {preset.name} API Key
              </Label>
              {preset.keyConsoleUrl && (!isCustomGateway || baseUrl.trim() === preset.baseUrl) ? (
                <button
                  type="button"
                  onClick={() => openExternal(preset.keyConsoleUrl!)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-info-foreground hover:underline"
                >
                  <span>如何获取 API Key</span>
                  <ExternalLinkIcon className="size-3" />
                </button>
              ) : (
                <span className="text-xs text-muted-foreground">请向网关管理员获取密钥</span>
              )}
            </div>
            <PasswordInput
              key={selectedKind + baseUrl}
              disabled={submitting}
              id="welcome-api-key"
              autoFocus={!isCustomGateway}
              autoComplete="off"
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                if (error) setError(null);
              }}
              placeholder={preset.placeholder}
              className="h-9 font-mono text-xs"
            />
          </div>

          {error && (
            <div className="flex flex-col gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive-foreground">
              <div className="flex items-start gap-2">
                <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                <span className="select-text break-words">{error}</span>
              </div>
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={submitting}
                  className="h-7 rounded-md px-2.5 text-xs"
                  onClick={() => void submit(true)}
                >
                  跳过验证，直接保存并进入
                </Button>
              </div>
            </div>
          )}
        </div>

        <p className="wrap-anywhere text-xs leading-relaxed text-muted-foreground">
          历史记录与密钥保存在本机。发起对话时，所需上下文会发送给你选择的模型服务商（{isCustomGateway ? baseUrl : preset.name}）。
        </p>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => openAppSettings("models")}
            className="text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            高级模型设置
          </button>
          <Button
            type="submit"
            size="sm"
            disabled={!canSubmit || submitting}
            className="h-8 gap-1.5 rounded-lg px-3.5 text-xs"
          >
            {submitting ? (
              <>
                <Spinner className="size-3.5" />
                <span>正在验证连接…</span>
              </>
            ) : (
              <>
                <span>验证并开始使用</span>
                <ArrowRightIcon className="size-3.5" />
              </>
            )}
          </Button>
        </div>
      </form>

      <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <CheckCircle2Icon className="size-3.5 shrink-0 text-success-foreground" />
          <span>长期记住你的习惯</span>
        </div>
        <div className="flex items-center gap-1.5">
          <CheckCircle2Icon className="size-3.5 shrink-0 text-success-foreground" />
          <span>重要操作先请你拍板</span>
        </div>
        <div className="flex items-center gap-1.5">
          <CheckCircle2Icon className="size-3.5 shrink-0 text-success-foreground" />
          <span>历史记录保存在本机</span>
        </div>
      </div>
    </div>
  );
}
