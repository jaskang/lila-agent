import type {
  ConnectorAccountView,
  ModelProfileBinding,
  ModelProfileKey,
  ModelProviderKind,
  ModelProviderTestResult,
  ModelProviderView,
} from "@lila/protocol";
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  KeyRoundIcon,
  LayersIcon,
  PlugIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  XCircleIcon,
} from "lucide-react";
import { useState } from "react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import {
  ConnectorAuthDialog,
  type AuthDialogConnectorId,
} from "@/components/overlays/connector-auth-dialog";
import { PasswordInput } from "@/components/overlays/password-input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  type AppSettingsTab,
  type ThemeMode,
  useWorkspaceStore,
} from "@/store/workspace-store";

const PROVIDER_KIND_OPTIONS: Array<{
  kind: ModelProviderKind;
  label: string;
  defaultName: string;
  defaultBaseUrl: string;
  defaultModel: string;
}> = [
  {
    kind: "deepseek",
    label: "DeepSeek 官方",
    defaultName: "DeepSeek",
    defaultBaseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-chat",
  },
  {
    kind: "openai_compatible",
    label: "OpenAI 兼容网关（火山 / 百炼 / 硅基流动 / 私有部署）",
    defaultName: "OpenAI 兼容网关",
    defaultBaseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "deepseek-ai/DeepSeek-V3",
  },
  {
    kind: "openai",
    label: "OpenAI",
    defaultName: "OpenAI",
    defaultBaseUrl: "",
    defaultModel: "gpt-4o-mini",
  },
  {
    kind: "anthropic",
    label: "Anthropic (Claude)",
    defaultName: "Anthropic",
    defaultBaseUrl: "",
    defaultModel: "claude-sonnet-4-20250514",
  },
  {
    kind: "google",
    label: "Google (Gemini)",
    defaultName: "Google Gemini",
    defaultBaseUrl: "",
    defaultModel: "gemini-2.5-flash",
  },
];

const PROFILE_LABELS: Record<ModelProfileKey, { label: string; desc: string }> = {
  lead: {
    label: "Lila 主对话",
    desc: "日常对话、轻查询直办与任务调度",
  },
  worker_reasoning: {
    label: "深度分析（Reasoning）",
    desc: "跨项目排期分析与复杂文档梳理",
  },
  worker_coding: {
    label: "工程师（Coding）",
    desc: "本地仓库排查、编辑与沙箱测试",
  },
  utility: {
    label: "后台归档（Utility）",
    desc: "滚动摘要压缩与定时早报初筛",
  },
};

function secretBadgeLabel(provider: ModelProviderView): string {
  if (!provider.hasSecret) return "未配置 Key";
  if (provider.secretSource === "keychain") return "钥匙串加密";
  if (provider.secretSource === "env") return "环境变量";
  return "本地加密";
}

interface ProviderFormState {
  id?: string;
  kind: ModelProviderKind;
  name: string;
  baseUrl: string;
  apiKey: string;
  testModelId: string;
  hasExistingSecret: boolean;
}

function ModelProfileRow({
  binding,
  providers,
  disabled,
  onSave,
}: {
  binding: ModelProfileBinding;
  providers: ModelProviderView[];
  disabled: boolean;
  onSave: (providerId: string, modelId: string) => Promise<void>;
}) {
  const [providerId, setProviderId] = useState(binding.providerId);
  const [modelId, setModelId] = useState(binding.modelId);
  const [saving, setSaving] = useState(false);

  const meta = PROFILE_LABELS[binding.profile];
  const dirty =
    providerId !== binding.providerId || modelId.trim() !== binding.modelId;

  const commit = async () => {
    const trimmed = modelId.trim();
    if (!trimmed || !dirty) return;
    setSaving(true);
    await onSave(providerId, trimmed);
    setSaving(false);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3">
      <div className="min-w-[180px] flex-1">
        <div className="text-[13.5px] font-medium text-foreground">
          {meta.label}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">{meta.desc}</div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          size="sm"
          disabled={disabled || saving}
          value={providerId}
          onChange={(e) => {
            const nextProviderId = e.target.value;
            setProviderId(nextProviderId);
            void onSave(nextProviderId, modelId.trim() || binding.modelId);
          }}
          className="w-[152px] bg-background"
        >
          {providers.map((p) => (
            <NativeSelectOption key={p.id} value={p.id}>
              {p.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>

        <Input
          value={modelId}
          disabled={disabled || saving}
          onChange={(e) => setModelId(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void commit();
            }
          }}
          onBlur={() => {
            if (dirty) void commit();
          }}
          placeholder="模型 ID"
          className="h-7 w-[196px] bg-background font-mono text-xs"
        />

        {dirty && (
          <Button
            size="xs"
            disabled={saving}
            className="h-7 rounded-lg px-2.5 text-xs"
            onClick={() => void commit()}
          >
            {saving ? <Spinner className="size-3" /> : "保存"}
          </Button>
        )}
      </div>
    </div>
  );
}

export function AppSettingsView() {
  const tab = useWorkspaceStore((s) => s.appSettingsTab);
  const themeMode = useWorkspaceStore((s) => s.themeMode);
  const connectors = useWorkspaceStore((s) => s.connectors);
  const modelProfiles = useWorkspaceStore((s) => s.modelProfiles);
  const modelSettings = useWorkspaceStore((s) => s.modelSettings);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const coreUrl = useWorkspaceStore((s) => s.coreUrl);
  const setTab = useWorkspaceStore((s) => s.setAppSettingsTab);
  const setView = useWorkspaceStore((s) => s.setView);
  const setThemeMode = useWorkspaceStore((s) => s.setThemeMode);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const upsertModelProvider = useWorkspaceStore((s) => s.upsertModelProvider);
  const deleteModelProvider = useWorkspaceStore((s) => s.deleteModelProvider);
  const testModelProvider = useWorkspaceStore((s) => s.testModelProvider);
  const updateModelProfile = useWorkspaceStore((s) => s.updateModelProfile);
  const deleteConnectorAccount = useWorkspaceStore(
    (s) => s.deleteConnectorAccount,
  );

  const [authDialogConnector, setAuthDialogConnector] =
    useState<AuthDialogConnectorId | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] =
    useState<ConnectorAccountView | null>(null);
  const [confirmDeleteProvider, setConfirmDeleteProvider] =
    useState<ModelProviderView | null>(null);
  const [justConfiguredModel, setJustConfiguredModel] = useState(false);
  const [showAdvancedRouting, setShowAdvancedRouting] = useState(false);

  const [providerDialogOpen, setProviderDialogOpen] = useState(false);
  const [form, setForm] = useState<ProviderFormState>({
    kind: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    apiKey: "",
    testModelId: "deepseek-chat",
    hasExistingSecret: false,
  });
  const [savingProvider, setSavingProvider] = useState(false);
  const [testingDialog, setTestingDialog] = useState(false);
  const [dialogTestResult, setDialogTestResult] =
    useState<ModelProviderTestResult | null>(null);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(
    null,
  );
  const [providerTestResults, setProviderTestResults] = useState<
    Record<string, ModelProviderTestResult>
  >({});

  const isCoreConnected = coreStatus === "connected" && modelSettings !== null;

  const configuredLeadProvider = modelSettings
    ? modelSettings.providers.find(
        (p) =>
          p.id ===
          modelSettings.profiles.find((b) => b.profile === "lead")?.providerId,
      )
    : undefined;

  const openConnectorAuth = (connectorId: AuthDialogConnectorId) => {
    setAuthDialogConnector(connectorId);
  };

  const tabs: {
    id: AppSettingsTab;
    label: string;
    icon: typeof PlugIcon;
    meta: string | number;
  }[] = [
    {
      id: "accounts",
      label: "连接账号",
      icon: PlugIcon,
      meta: isCoreConnected
        ? connectorAccounts.length
        : connectors.filter((c) => c.tone !== "muted").length,
    },
    {
      id: "models",
      label: "模型与路由",
      icon: LayersIcon,
      meta: configuredLeadProvider?.name ?? "DeepSeek",
    },
    {
      id: "appearance",
      label: "外观与通用",
      icon: SlidersHorizontalIcon,
      meta:
        themeMode === "system"
          ? "跟随系统"
          : themeMode === "dark"
            ? "深色"
            : "浅色",
    },
  ];

  const openCreateProvider = () => {
    setDialogTestResult(null);
    setForm({
      kind: "openai_compatible",
      name: "OpenAI 兼容网关",
      baseUrl: "https://api.siliconflow.cn/v1",
      apiKey: "",
      testModelId: "deepseek-ai/DeepSeek-V3",
      hasExistingSecret: false,
    });
    setProviderDialogOpen(true);
  };

  const openEditProvider = (provider: ModelProviderView) => {
    const preset = PROVIDER_KIND_OPTIONS.find((o) => o.kind === provider.kind);
    const boundProfile = modelSettings?.profiles.find(
      (b) => b.providerId === provider.id,
    );
    setDialogTestResult(null);
    setForm({
      id: provider.id,
      kind: provider.kind,
      name: provider.name,
      baseUrl: provider.baseUrl ?? "",
      apiKey: "",
      testModelId: boundProfile?.modelId ?? preset?.defaultModel ?? "deepseek-chat",
      hasExistingSecret: provider.hasSecret,
    });
    setProviderDialogOpen(true);
  };

  const handleKindChange = (nextKind: ModelProviderKind) => {
    const preset = PROVIDER_KIND_OPTIONS.find((o) => o.kind === nextKind);
    setForm((prev) => ({
      ...prev,
      kind: nextKind,
      name: prev.id ? prev.name : preset?.defaultName ?? prev.name,
      baseUrl: preset?.defaultBaseUrl ?? "",
      testModelId: preset?.defaultModel ?? prev.testModelId,
    }));
    setDialogTestResult(null);
  };

  const handleSaveProvider = async () => {
    if (!form.name.trim()) return;
    const hadNoSecret = !form.hasExistingSecret && Boolean(form.apiKey.trim());
    setSavingProvider(true);
    const ok = await upsertModelProvider({
      id: form.id,
      kind: form.kind,
      name: form.name.trim(),
      baseUrl: form.baseUrl.trim() || undefined,
      apiKey: form.apiKey.trim() || undefined,
    });
    setSavingProvider(false);
    if (ok) {
      setProviderDialogOpen(false);
      if (hadNoSecret) {
        setJustConfiguredModel(true);
      }
    }
  };

  const handleTestInDialog = async () => {
    setTestingDialog(true);
    setDialogTestResult(null);
    const result = await testModelProvider({
      providerId: form.id,
      kind: form.kind,
      name: form.name.trim() || "Custom",
      baseUrl: form.baseUrl.trim() || undefined,
      apiKey: form.apiKey.trim() || undefined,
      modelId: form.testModelId.trim() || undefined,
    });
    setDialogTestResult(result);
    setTestingDialog(false);
  };

  const handleTestCardProvider = async (provider: ModelProviderView) => {
    setTestingProviderId(provider.id);
    const result = await testModelProvider({ providerId: provider.id });
    setProviderTestResults((prev) => ({ ...prev, [provider.id]: result }));
    setTestingProviderId(null);
  };

  const themeOptions: Array<{ mode: ThemeMode; label: string }> = [
    { mode: "system", label: "跟随系统" },
    { mode: "light", label: "浅色" },
    { mode: "dark", label: "深色" },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            应用设置
          </span>
          <Badge
            variant="secondary"
            className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground"
          >
            全局生效
          </Badge>
        </div>
        <Button
          variant="secondary"
          size="xs"
          className="h-[26px] rounded-lg px-2.5 text-xs"
          onClick={() => setView("chat")}
        >
          返回对话
        </Button>
      </div>

      {/* Horizontal Sub-Navigation Tabs (no nested double sidebar) */}
      <div className="flex shrink-0 items-center gap-1 px-5 py-2 shadow-[inset_0_-1px_0_var(--border)]">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] transition-colors",
                active
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              <span>{t.label}</span>
              <span className="max-w-[84px] truncate text-[11px] text-muted-foreground/75">
                {t.meta}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[760px] flex-col gap-5">
          {tab === "accounts" && (
            <>
              <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                <h2 className="text-base font-semibold tracking-tight">
                  外部连接账号（全局授权）
                </h2>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  在这里完成一次账号连接，之后再到各空间的「数据源」勾选要关注的资源范围。
                </p>
              </div>

              <div className="grid grid-cols-[repeat(auto-fill,minmax(248px,1fr))] gap-3">
                {connectors.map((c) => {
                  const liveAccounts = isCoreConnected
                    ? connectorAccounts.filter((a) => a.connectorId === c.id)
                    : [];
                  const isPollSupported =
                    c.id === "github" ||
                    c.id === "asana" ||
                    c.id === "email" ||
                    c.id === "mcp-bridge";
                  const isWhatsApp = c.id === "whatsapp";
                  const waAccount = isWhatsApp ? liveAccounts[0] : undefined;
                  const liveConnected = isWhatsApp
                    ? waAccount?.authState === "connected"
                    : liveAccounts.length > 0;
                  const displayStatus = isCoreConnected
                    ? c.id === "local"
                      ? "OS 沙箱保护"
                      : isWhatsApp
                        ? waAccount?.authState === "connected"
                          ? "长连接在线"
                          : waAccount?.authState === "reauth_required"
                            ? "需重新扫码"
                            : waAccount?.authState === "error"
                              ? "连接异常"
                              : "未连接"
                        : isPollSupported
                          ? liveConnected
                            ? `已授权 ${liveAccounts.length} 个`
                            : "未授权"
                          : "规划中"
                    : c.statusLabel;
                  const displayTone = isCoreConnected
                    ? c.id === "local"
                      ? "muted"
                      : liveConnected
                        ? "success"
                        : waAccount?.authState === "reauth_required"
                          ? "info"
                          : "muted"
                    : c.tone;

                  return (
                    <div
                      key={c.id}
                      className="flex flex-col justify-between gap-3.5 rounded-xl bg-surface p-4"
                    >
                      <div className="flex flex-col gap-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-md bg-background text-foreground ring-1 ring-border">
                              <ChannelGlyph icon={c.icon} />
                            </span>
                            <div>
                              <div className="text-[13.5px] font-semibold text-foreground">
                                {c.name}
                              </div>
                              <div className="text-[11.5px] text-muted-foreground">
                                {c.mode}
                              </div>
                            </div>
                          </div>
                          <Badge
                            variant="secondary"
                            className={cn(
                              "h-5 rounded-md px-2 text-[11px] font-medium",
                              displayTone === "success"
                                ? "bg-success/10 text-success-foreground"
                                : displayTone === "info"
                                  ? "bg-info/10 text-info-foreground"
                                  : "bg-background text-muted-foreground ring-1 ring-border",
                            )}
                          >
                            {displayStatus}
                          </Badge>
                        </div>

                        {isCoreConnected && liveAccounts.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {liveAccounts.map((acc) => (
                              <div
                                key={acc.id}
                                className="flex items-center justify-between gap-2 rounded-md bg-background px-2.5 py-1 text-xs ring-1 ring-border"
                              >
                                <span className="truncate text-foreground">
                                  {acc.displayName}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`移除 ${acc.displayName}`}
                                  onClick={() => setConfirmDeleteAccount(acc)}
                                  className="text-muted-foreground hover:text-destructive-foreground"
                                >
                                  <Trash2Icon className="size-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            {isCoreConnected
                              ? c.id === "local"
                                ? "在各空间「数据源」中直接绑定本地代码目录"
                                : c.id === "whatsapp"
                                  ? "尚未扫码连接，点击右侧按钮绑定个人号"
                                  : "尚未授权账号，点击右侧按钮连接"
                              : c.scopes}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-end">
                        {c.id === "whatsapp" ? (
                          <Button
                            size="xs"
                            className="h-[26px] rounded-lg px-2.5 text-xs"
                            onClick={() => setActiveDialog("qr")}
                          >
                            {waAccount ? "扫码重连" : "扫码连接"}
                          </Button>
                        ) : isCoreConnected && isPollSupported ? (
                          <div className="flex items-center gap-1.5">
                            {liveConnected && (
                              <Button
                                variant="ghost"
                                size="xs"
                                className="h-[26px] rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                                onClick={() => setView("scopes")}
                              >
                                分配范围
                              </Button>
                            )}
                            <Button
                              variant={liveConnected ? "outline" : "default"}
                              size="xs"
                              className="h-[26px] rounded-lg px-2.5 text-xs"
                              onClick={() =>
                                openConnectorAuth(
                                  c.id as
                                    | "github"
                                    | "asana"
                                    | "email"
                                    | "mcp-bridge",
                                )
                              }
                            >
                              {liveConnected ? "新增账号" : "授权连接"}
                            </Button>
                          </div>
                        ) : (
                          <Button
                            variant="outline"
                            size="xs"
                            className="h-[26px] rounded-lg px-2.5 text-xs"
                            onClick={() => setView("scopes")}
                          >
                            按空间分配范围
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tab === "models" && (
            <>
              <div className="flex items-end justify-between gap-3 pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                <div>
                  <h2 className="text-base font-semibold tracking-tight">
                    模型与路由
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    为日常对话、深度分析和后台任务选择服务商与模型。
                  </p>
                </div>
                {isCoreConnected && (
                  <Button
                    size="xs"
                    className="h-7 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs"
                    onClick={openCreateProvider}
                  >
                    <PlusIcon className="size-3.5" />
                    <span>新增服务商</span>
                  </Button>
                )}
              </div>

              {justConfiguredModel && (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-success/10 px-4 py-2.5 text-xs text-success-foreground">
                  <div className="flex items-center gap-2">
                    <CheckCircle2Icon className="size-4 shrink-0" />
                    <span>模型凭据已加密保存，现在可以回到空间直接与 Lila 对话。</span>
                  </div>
                  <Button
                    size="xs"
                    className="h-7 shrink-0 rounded-lg px-2.5 text-xs"
                    onClick={() => {
                      setJustConfiguredModel(false);
                      setView("chat");
                    }}
                  >
                    返回开始对话
                  </Button>
                </div>
              )}

              {isCoreConnected && modelSettings ? (
                <>
                  <div className="flex flex-col gap-2.5">
                    <div className="text-xs font-medium text-muted-foreground">
                      模型服务商与凭据
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
                      {modelSettings.providers.map((provider) => {
                        const testResult = providerTestResults[provider.id];
                        const isTesting = testingProviderId === provider.id;
                        return (
                          <div
                            key={provider.id}
                            className="flex flex-col justify-between gap-3 rounded-xl bg-surface p-4"
                          >
                            <div className="flex flex-col gap-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate text-[13.5px] font-semibold text-foreground">
                                    {provider.name}
                                  </div>
                                  <div className="truncate font-mono text-[11.5px] text-muted-foreground">
                                    {provider.baseUrl || provider.kind}
                                  </div>
                                </div>
                                <Badge
                                  variant="secondary"
                                  className={cn(
                                    "h-5 shrink-0 rounded-md px-2 text-[11px] font-medium",
                                    provider.hasSecret
                                      ? "bg-success/10 text-success-foreground"
                                      : "bg-warning/10 text-warning-foreground",
                                  )}
                                >
                                  {secretBadgeLabel(provider)}
                                </Badge>
                              </div>

                              {testResult && (
                                <div
                                  className={cn(
                                    "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px]",
                                    testResult.ok
                                      ? "bg-success/10 text-success-foreground"
                                      : "bg-destructive/10 text-destructive-foreground",
                                  )}
                                >
                                  {testResult.ok ? (
                                    <>
                                      <CheckCircle2Icon className="size-3.5 shrink-0" />
                                      <span className="truncate">
                                        连通正常 · {testResult.modelId} (
                                        {testResult.latencyMs}ms)
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <XCircleIcon className="size-3.5 shrink-0" />
                                      <span className="truncate">
                                        {testResult.error}
                                      </span>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="xs"
                                  variant={provider.hasSecret ? "outline" : "default"}
                                  className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
                                  onClick={() => openEditProvider(provider)}
                                >
                                  <KeyRoundIcon className="size-3" />
                                  <span>
                                    {provider.hasSecret ? "编辑配置" : "填写 API Key"}
                                  </span>
                                </Button>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  disabled={isTesting}
                                  className="h-[26px] gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                                  onClick={() =>
                                    void handleTestCardProvider(provider)
                                  }
                                >
                                  {isTesting ? (
                                    <Spinner className="size-3" />
                                  ) : null}
                                  <span>测试连接</span>
                                </Button>
                              </div>

                              {modelSettings.providers.length > 1 && (
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={`删除 ${provider.name}`}
                                  className="size-[26px] rounded-lg text-muted-foreground hover:text-destructive-foreground"
                                  onClick={() => setConfirmDeleteProvider(provider)}
                                >
                                  <Trash2Icon className="size-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedRouting((v) => !v)}
                      className="flex w-full items-center justify-between rounded-xl bg-surface px-4 py-3 text-left transition-colors hover:bg-muted/70"
                    >
                      <div>
                        <div className="text-[13px] font-medium text-foreground">
                          高级：按任务类型分别指定模型
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          默认所有任务共用主模型，需要精细控成本或切换代码专用模型时可展开调整
                        </div>
                      </div>
                      {showAdvancedRouting ? (
                        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                      )}
                    </button>

                    {showAdvancedRouting &&
                      modelSettings.profiles.map((binding) => (
                        <ModelProfileRow
                          key={`${binding.profile}-${binding.providerId}-${binding.modelId}`}
                          binding={binding}
                          providers={modelSettings.providers}
                          disabled={!isCoreConnected}
                          onSave={async (providerId, modelId) => {
                            await updateModelProfile({
                              profile: binding.profile,
                              providerId,
                              modelId,
                            });
                          }}
                        />
                      ))}
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="rounded-xl bg-info/10 px-4 py-2.5 text-xs text-info-foreground">
                    当前为浏览器预览模式，启动桌面应用连接本地 Core 后可真实保存 API Key 并测试模型连通性。
                  </div>
                  {modelProfiles.map((p) => (
                    <div
                      key={p.label}
                      className="flex items-center justify-between gap-3.5 rounded-xl bg-surface px-4 py-3"
                    >
                      <div>
                        <div className="text-[13.5px] font-medium text-foreground">
                          {p.label}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {p.desc}
                        </div>
                      </div>
                      <Badge
                        variant="secondary"
                        className="h-5 rounded-md bg-background px-2 text-[11px] font-medium text-muted-foreground ring-1 ring-border"
                      >
                        {p.model}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === "appearance" && (
            <>
              <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                <h2 className="text-base font-semibold tracking-tight">
                  外观与本地服务
                </h2>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  个性化界面显示模式，并查看本地后台服务的运行状态。所有数据仅保存在你的本机。
                </p>
              </div>

              <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-foreground">
                      外观主题
                    </div>
                    <div className="text-[12.5px] text-muted-foreground">
                      选择固定浅色、深色，或自动跟随操作系统外观
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-0.5 rounded-lg bg-background p-0.5 ring-1 ring-border">
                    {themeOptions.map((opt) => (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => setThemeMode(opt.mode)}
                        className={cn(
                          "h-[26px] rounded-md px-3 text-xs font-medium transition-colors",
                          themeMode === opt.mode
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl bg-surface px-4 py-3">
                <div>
                  <div className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
                    <StatusDot
                      tone={
                        coreStatus === "connected"
                          ? "success"
                          : coreStatus === "connecting"
                            ? "warning"
                            : "info"
                      }
                    />
                    本地常驻后台服务（Core）
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    <span className="select-text font-mono">{coreUrl}</span> · 关闭桌面窗口后继续保活外部连接与定时汇报
                  </div>
                </div>
                <Badge
                  variant="secondary"
                  className={cn(
                    "h-5 rounded-md px-2 text-[11px] font-medium",
                    coreStatus === "connected"
                      ? "bg-success/10 text-success-foreground"
                      : coreStatus === "connecting"
                        ? "bg-warning/10 text-warning-foreground"
                        : "bg-info/10 text-info-foreground",
                  )}
                >
                  {coreStatus === "connected"
                    ? "已连接"
                    : coreStatus === "connecting"
                      ? "连接中"
                      : "预览模式"}
                </Badge>
              </div>
            </>
          )}
        </div>
      </div>

      {/* External Connector Auth Dialog */}
      <ConnectorAuthDialog
        connectorId={authDialogConnector}
        onClose={() => setAuthDialogConnector(null)}
      />

      {/* Model Provider Create / Edit Dialog */}
      <Dialog open={providerDialogOpen} onOpenChange={setProviderDialogOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>
              {form.id ? `配置模型服务商 · ${form.name}` : "新增模型服务商"}
            </DialogTitle>
            <DialogDescription>
              API Key 会保存在本机的加密凭据存储中。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3.5 py-1">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="provider-kind" className="text-xs">
                服务商类型
              </Label>
              <NativeSelect
                id="provider-kind"
                value={form.kind}
                onChange={(e) =>
                  handleKindChange(e.target.value as ModelProviderKind)
                }
                className="w-full"
              >
                {PROVIDER_KIND_OPTIONS.map((opt) => (
                  <NativeSelectOption key={opt.kind} value={opt.kind}>
                    {opt.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="provider-name" className="text-xs">
                显示名称
              </Label>
              <Input
                id="provider-name"
                value={form.name}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, name: e.target.value }))
                }
                placeholder="例如：DeepSeek / 火山方舟"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="provider-base-url" className="text-xs">
                Base URL
                {form.kind === "openai_compatible" ? "（必填）" : "（可选）"}
              </Label>
              <Input
                id="provider-base-url"
                value={form.baseUrl}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, baseUrl: e.target.value }))
                }
                placeholder="https://api.deepseek.com"
                className="font-mono text-xs"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="provider-api-key" className="text-xs">
                API Key
              </Label>
              <PasswordInput
                id="provider-api-key"
                autoComplete="off"
                value={form.apiKey}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, apiKey: e.target.value }))
                }
                placeholder={
                  form.hasExistingSecret
                    ? "已有凭据，留空则保留"
                    : "sk-..."
                }
                className="font-mono text-xs"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="provider-test-model" className="text-xs">
                测试用 Model ID
              </Label>
              <Input
                id="provider-test-model"
                value={form.testModelId}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, testModelId: e.target.value }))
                }
                placeholder="deepseek-chat"
                className="font-mono text-xs"
              />
            </div>

            {dialogTestResult && (
              <div
                className={cn(
                  "flex items-start gap-2 rounded-lg px-3 py-2 text-xs",
                  dialogTestResult.ok
                    ? "bg-success/10 text-success-foreground"
                    : "bg-destructive/10 text-destructive-foreground",
                )}
              >
                {dialogTestResult.ok ? (
                  <>
                    <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      连接成功（{dialogTestResult.modelId}，耗时{" "}
                      {dialogTestResult.latencyMs}ms，返回：
                      {dialogTestResult.replyPreview}）
                    </span>
                  </>
                ) : (
                  <>
                    <XCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                    <span className="break-all">{dialogTestResult.error}</span>
                  </>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testingDialog}
              onClick={() => void handleTestInDialog()}
            >
              {testingDialog ? (
                <>
                  <Spinner className="mr-1.5 size-3.5" />
                  <span>测试中…</span>
                </>
              ) : (
                "测试连接"
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={savingProvider || !form.name.trim()}
              onClick={() => void handleSaveProvider()}
            >
              {savingProvider ? "保存中…" : "保存配置"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDeleteAccount !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteAccount(null);
        }}
        title="移除外部连接账号？"
        description={
          confirmDeleteAccount
            ? `移除「${confirmDeleteAccount.displayName}」后，该账号下绑定的所有空间数据源都会停止同步，且本地凭据将被清除。`
            : ""
        }
        confirmLabel="确认移除"
        onConfirm={() => {
          if (confirmDeleteAccount) {
            void deleteConnectorAccount(confirmDeleteAccount.id);
          }
        }}
      />

      <ConfirmDialog
        open={confirmDeleteProvider !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteProvider(null);
        }}
        title="删除模型服务商？"
        description={
          confirmDeleteProvider
            ? `确定删除「${confirmDeleteProvider.name}」及其加密保存的 API Key 吗？使用该服务商的路由档位需重新指派。`
            : ""
        }
        confirmLabel="确认删除"
        onConfirm={() => {
          if (confirmDeleteProvider) {
            void deleteModelProvider(confirmDeleteProvider.id);
          }
        }}
      />
    </div>
  );
}
