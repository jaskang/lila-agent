import type { ModelProviderKind } from "@lila/protocol";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  ExternalLinkIcon,
} from "lucide-react";
import { useState } from "react";
import { ModelIdCombobox } from "@/components/overlays/model-id-combobox";
import { PasswordInput } from "@/components/overlays/password-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";

import { QUICK_PROVIDERS, openModelLink } from "@/lib/model-presets";
import { ChatGptLogin, ModelBindingDialog } from "@/components/overlays/model-binding-dialog";

export function WelcomeSetup() {
  const quickSetupModelProvider = useWorkspaceStore(
    (s) => s.quickSetupModelProvider,
  );
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);

  const [setupMethod, setSetupMethod] = useState<"api_key" | "chatgpt">("api_key");
  const [selectedKind, setSelectedKind] = useState<ModelProviderKind>("deepseek");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [modelId, setModelId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preset =
    QUICK_PROVIDERS.find((p) => p.kind === selectedKind) ?? QUICK_PROVIDERS[0]!;
  const isCustomGateway = selectedKind === "openai_compatible";
  const canSubmit =
    apiKey.trim().length > 0 &&
    (!isCustomGateway || (URL.canParse(baseUrl.trim()) && /^https?:\/\//i.test(baseUrl.trim()) && modelId.trim().length > 0));

  const [connected, setConnected] = useState<string>();
  const settings = useWorkspaceStore((s) => s.modelSettings);
  const accounts = settings?.providers.filter((p) => p.kind === "chatgpt") ?? [];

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
    <div className="mx-auto my-10 flex w-full max-w-[480px] flex-col gap-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">欢迎使用 Lila</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          连接模型后就能开始对话。重要操作会先请你确认。
        </p>
      </div>

      <Tabs
        value={setupMethod}
        onValueChange={(v) => {
          if (v === "api_key" || v === "chatgpt") setSetupMethod(v);
        }}
        className="flex flex-col gap-3"
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="api_key" className="text-xs">
            API Key 接入
          </TabsTrigger>
          <TabsTrigger value="chatgpt" className="text-xs">
            ChatGPT 账号登录
          </TabsTrigger>
        </TabsList>

        <TabsContent value="chatgpt" className="mt-0">
          <div className="flex flex-col gap-4 pt-2">
            <p className="text-sm leading-relaxed text-muted-foreground">
              登录后使用 ChatGPT 套餐额度，无需 API Key。
            </p>
            <div className="flex flex-col gap-2">
              <ChatGptLogin onConnected={setConnected} disabled={submitting} />
              {accounts.map((account) =>
                account.hasSecret ? (
                  <Button
                    variant="outline"
                    key={account.id}
                    onClick={() => setConnected(account.id)}
                  >
                    <span className="truncate">使用 {account.name}</span>
                  </Button>
                ) : (
                  <div
                    key={account.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span
                      className="truncate text-xs text-muted-foreground"
                      title={account.name}
                    >
                      {account.name}
                    </span>
                    <ChatGptLogin
                      account={account}
                      onConnected={setConnected}
                      disabled={submitting}
                    />
                  </div>
                ),
              )}
            </div>
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => openAppSettings("models")}
                className="text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                高级模型设置
              </button>
              <span className="text-xs text-muted-foreground">凭据加密保存在本机</span>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="api_key" className="mt-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit(false);
            }}
            className="flex flex-col gap-5 pt-2"
          >
            <div role="group" aria-label="模型服务商" className="grid grid-cols-3 gap-1.5">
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
                      "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors",
                      active
                        ? "bg-accent text-foreground ring-1 ring-ring"
                        : "bg-surface text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <span>{p.label}</span>
                    {p.badge && !active && (
                      <span className="text-xs text-muted-foreground">{p.badge}</span>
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
                      接口地址
                    </Label>
                    <Input
                      id="welcome-base-url"
                      value={baseUrl}
                      disabled={submitting}
                      onChange={(e) => {
                        setBaseUrl(e.target.value);
                        setModelId("");
                        setError(null);
                      }}
                      placeholder="https://example.com/v1"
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
                      onClick={() => openModelLink(preset.keyConsoleUrl!)}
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
                  key={selectedKind}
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
              历史记录保存在本机，密钥在本机加密保存。对话所需的上下文会发送至{isCustomGateway ? baseUrl || "自定义网关" : preset.name}。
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
        </TabsContent>
      </Tabs>
      {connected && settings && (
        <ModelBindingDialog settings={settings} profile="lead" initialId={connected}
          onClose={() => setConnected(undefined)} />
      )}
    </div>
  );
}
