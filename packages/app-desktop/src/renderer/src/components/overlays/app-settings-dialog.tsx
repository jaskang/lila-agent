import type {
  ConnectorAccountView,
  ModelProfileBinding,
  ModelProfileKey,
  ModelProviderKind,
  ModelProviderTestResult,
  ModelProviderView,
} from "@lila/protocol";
import {
  ArrowLeftIcon,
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
  XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import {
  ConnectorAuthForm,
  getConnectorAuthTitle,
  type AuthDialogConnectorId,
} from "@/components/overlays/connector-auth-dialog";
import {
  invalidateModelCache,
  ModelIdCombobox,
} from "@/components/overlays/model-id-combobox";
import { PasswordInput } from "@/components/overlays/password-input";
import { WhatsAppQrPanel } from "@/components/overlays/whatsapp-qr-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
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
}> = [
  {
    kind: "deepseek",
    label: "DeepSeek 官方",
    defaultName: "DeepSeek",
    defaultBaseUrl: "https://api.deepseek.com",
  },
  {
    kind: "openai_compatible",
    label: "OpenAI 兼容网关（火山 / 百炼 / 硅基流动 / 私有部署）",
    defaultName: "OpenAI 兼容网关",
    defaultBaseUrl: "https://api.siliconflow.cn/v1",
  },
  {
    kind: "openai",
    label: "OpenAI",
    defaultName: "OpenAI",
    defaultBaseUrl: "",
  },
  {
    kind: "anthropic",
    label: "Anthropic (Claude)",
    defaultName: "Anthropic",
    defaultBaseUrl: "",
  },
  {
    kind: "google",
    label: "Google (Gemini)",
    defaultName: "Google Gemini",
    defaultBaseUrl: "",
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

type SettingsSubpage =
  | { kind: "connector-auth"; connectorId: AuthDialogConnectorId }
  | { kind: "whatsapp-qr" }
  | { kind: "model-provider" };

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
  const listModelProviderModels = useWorkspaceStore(
    (s) => s.listModelProviderModels,
  );
  const [providerId, setProviderId] = useState(binding.providerId);
  const [modelId, setModelId] = useState(binding.modelId);
  const [saving, setSaving] = useState(false);

  const meta = PROFILE_LABELS[binding.profile];
  const currentProvider =
    providers.find((p) => p.id === providerId) ?? providers[0];

  const commit = async (nextProviderId: string, nextModelId: string) => {
    const trimmed = nextModelId.trim();
    if (!trimmed) return;
    setSaving(true);
    await onSave(nextProviderId, trimmed);
    setSaving(false);
  };

  const handleProviderChange = async (nextProviderId: string) => {
    setProviderId(nextProviderId);
    const nextProvider = providers.find((p) => p.id === nextProviderId);
    let nextModel = modelId.trim() || binding.modelId;

    if (nextProvider) {
      setSaving(true);
      const res = await listModelProviderModels({
        providerId: nextProvider.id,
        kind: nextProvider.kind,
        baseUrl: nextProvider.baseUrl,
      });
      if (res.models.length > 0 && !res.models.some((m) => m.id === nextModel)) {
        nextModel = res.models[0]!.id;
        setModelId(nextModel);
      }
      await onSave(nextProviderId, nextModel);
      setSaving(false);
      return;
    }

    await commit(nextProviderId, nextModel);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3">
      <div className="min-w-[160px] flex-1">
        <div className="text-sm font-medium text-foreground">
          {meta.label}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">{meta.desc}</div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          size="sm"
          disabled={disabled || saving}
          value={providerId}
          onChange={(e) => void handleProviderChange(e.target.value)}
          className="w-[144px] bg-background"
        >
          {providers.map((p) => (
            <NativeSelectOption key={p.id} value={p.id}>
              {p.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>

        <ModelIdCombobox
          size="sm"
          align="end"
          value={modelId}
          kind={currentProvider?.kind ?? "deepseek"}
          providerId={currentProvider?.id}
          baseUrl={currentProvider?.baseUrl}
          disabled={disabled || saving}
          onChange={(nextModel) => {
            setModelId(nextModel);
            void commit(providerId, nextModel);
          }}
          className="w-[208px]"
        />

        {saving && <Spinner className="size-3.5 shrink-0 text-muted-foreground" />}
      </div>
    </div>
  );
}

export function AppSettingsDialog() {
  const open = useWorkspaceStore((s) => s.appSettingsOpen);
  const tab = useWorkspaceStore((s) => s.appSettingsTab);
  const themeMode = useWorkspaceStore((s) => s.themeMode);
  const connectors = useWorkspaceStore((s) => s.connectors);
  const modelProfiles = useWorkspaceStore((s) => s.modelProfiles);
  const modelSettings = useWorkspaceStore((s) => s.modelSettings);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const coreUrl = useWorkspaceStore((s) => s.coreUrl);
  const setOpen = useWorkspaceStore((s) => s.setAppSettingsOpen);
  const setTab = useWorkspaceStore((s) => s.setAppSettingsTab);
  const setView = useWorkspaceStore((s) => s.setView);
  const setThemeMode = useWorkspaceStore((s) => s.setThemeMode);
  const upsertModelProvider = useWorkspaceStore((s) => s.upsertModelProvider);
  const deleteModelProvider = useWorkspaceStore((s) => s.deleteModelProvider);
  const testModelProvider = useWorkspaceStore((s) => s.testModelProvider);
  const updateModelProfile = useWorkspaceStore((s) => s.updateModelProfile);
  const deleteConnectorAccount = useWorkspaceStore(
    (s) => s.deleteConnectorAccount,
  );
  const connectWhatsApp = useWorkspaceStore((s) => s.connectWhatsApp);

  const [subpage, setSubpage] = useState<SettingsSubpage | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] =
    useState<ConnectorAccountView | null>(null);
  const [confirmDeleteProvider, setConfirmDeleteProvider] =
    useState<ModelProviderView | null>(null);
  const [justConfiguredModel, setJustConfiguredModel] = useState(false);
  const [showAdvancedRouting, setShowAdvancedRouting] = useState(false);

  const [form, setForm] = useState<ProviderFormState>({
    kind: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    apiKey: "",
    testModelId: "",
    hasExistingSecret: false,
  });
  const [savingProvider, setSavingProvider] = useState(false);
  const [testingForm, setTestingForm] = useState(false);
  const [formTestResult, setFormTestResult] =
    useState<ModelProviderTestResult | null>(null);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(
    null,
  );
  const [providerTestResults, setProviderTestResults] = useState<
    Record<string, ModelProviderTestResult>
  >({});

  useEffect(() => {
    if (!open) {
      setSubpage(null);
      setJustConfiguredModel(false);
      setFormTestResult(null);
    }
  }, [open]);

  const isCoreConnected = coreStatus === "connected" && modelSettings !== null;

  const configuredLeadProvider = modelSettings
    ? modelSettings.providers.find(
        (p) =>
          p.id ===
          modelSettings.profiles.find((b) => b.profile === "lead")?.providerId,
      )
    : undefined;

  const handleSelectTab = (nextTab: AppSettingsTab) => {
    setSubpage(null);
    setTab(nextTab);
  };

  const closeAndNavigate = (targetView: "chat" | "scopes") => {
    setOpen(false);
    setView(targetView);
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
    setFormTestResult(null);
    setForm({
      kind: "openai_compatible",
      name: "OpenAI 兼容网关",
      baseUrl: "https://api.siliconflow.cn/v1",
      apiKey: "",
      testModelId: "",
      hasExistingSecret: false,
    });
    setSubpage({ kind: "model-provider" });
  };

  const openEditProvider = (provider: ModelProviderView) => {
    const boundProfile = modelSettings?.profiles.find(
      (b) => b.providerId === provider.id,
    );
    setFormTestResult(null);
    setForm({
      id: provider.id,
      kind: provider.kind,
      name: provider.name,
      baseUrl: provider.baseUrl ?? "",
      apiKey: "",
      testModelId: boundProfile?.modelId ?? "",
      hasExistingSecret: provider.hasSecret,
    });
    setSubpage({ kind: "model-provider" });
  };

  const handleKindChange = (nextKind: ModelProviderKind) => {
    const preset = PROVIDER_KIND_OPTIONS.find((o) => o.kind === nextKind);
    setForm((prev) => ({
      ...prev,
      kind: nextKind,
      name: prev.id ? prev.name : preset?.defaultName ?? prev.name,
      baseUrl: preset?.defaultBaseUrl ?? "",
      testModelId: "",
    }));
    setFormTestResult(null);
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
      invalidateModelCache(form.id);
      setSubpage(null);
      if (hadNoSecret) {
        setJustConfiguredModel(true);
      }
    }
  };

  const handleTestInForm = async () => {
    setTestingForm(true);
    setFormTestResult(null);
    const result = await testModelProvider({
      providerId: form.id,
      kind: form.kind,
      name: form.name.trim() || "Custom",
      baseUrl: form.baseUrl.trim() || undefined,
      apiKey: form.apiKey.trim() || undefined,
      modelId: form.testModelId.trim() || undefined,
    });
    setFormTestResult(result);
    setTestingForm(false);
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

  const activeTabMeta = tabs.find((t) => t.id === tab) ?? tabs[0];

  const subpageBackLabel =
    subpage?.kind === "model-provider" ? "模型与路由" : "连接账号";

  const subpageTitle =
    subpage?.kind === "connector-auth"
      ? getConnectorAuthTitle(subpage.connectorId)
      : subpage?.kind === "whatsapp-qr"
        ? "连接个人 WhatsApp"
        : subpage?.kind === "model-provider"
          ? form.id
            ? `配置模型服务商 · ${form.name}`
            : "新增模型服务商"
          : "";

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen, eventDetails) => {
          if (
            !nextOpen &&
            eventDetails?.reason === "escape-key" &&
            subpage !== null &&
            confirmDeleteAccount === null &&
            confirmDeleteProvider === null
          ) {
            eventDetails.cancel();
            setSubpage(null);
            return;
          }
          setOpen(nextOpen);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="flex h-[min(640px,calc(100vh-3rem))] w-[min(880px,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden bg-background p-0 ring-1 ring-border sm:max-w-[880px] sm:flex-row"
        >
          <DialogDescription className="sr-only">
            管理全局外部连接账号、模型服务商与路由配置、外观主题及本机后台服务状态
          </DialogDescription>

          {/* Left Category Navigation Sidebar */}
          <aside className="flex shrink-0 flex-col border-b border-border bg-surface sm:w-[208px] sm:border-r sm:border-b-0">
            <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-4 sm:border-b sm:border-border">
              <div className="flex items-center gap-2">
                <DialogTitle className="text-sm font-semibold tracking-tight text-foreground">
                  应用设置
                </DialogTitle>
                <Badge
                  variant="secondary"
                  className="h-[18px] rounded-md bg-background px-1.5 text-xs font-medium text-muted-foreground ring-1 ring-border"
                >
                  全局
                </Badge>
              </div>
              <DialogClose
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-7 rounded-lg text-muted-foreground hover:text-foreground sm:hidden"
                    aria-label="关闭应用设置"
                  />
                }
              >
                <XIcon className="size-3.5" />
              </DialogClose>
            </div>

            <nav
              aria-label="应用设置分类"
              className="flex gap-1 overflow-x-auto px-2.5 pb-2.5 sm:flex-1 sm:flex-col sm:overflow-x-visible sm:overflow-y-auto sm:py-2.5"
            >
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectTab(t.id)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex shrink-0 items-center justify-between gap-2 rounded-lg px-2.5 py-[7px] text-left text-sm transition-colors active:scale-[0.98] sm:w-full",
                      active
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-muted-foreground hover:bg-muted/65 hover:text-foreground",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="size-3.5 shrink-0" />
                      <span className="truncate">{t.label}</span>
                    </span>
                    <span className="hidden max-w-[68px] shrink-0 truncate text-xs text-muted-foreground/80 tabular-nums sm:inline">
                      {t.meta}
                    </span>
                  </button>
                );
              })}
            </nav>

            <div className="hidden shrink-0 items-center justify-between gap-2 border-t border-border px-3.5 py-2.5 text-xs text-muted-foreground sm:flex">
              <span className="flex min-w-0 items-center gap-1.5">
                <StatusDot
                  tone={
                    coreStatus === "connected"
                      ? "success"
                      : coreStatus === "connecting" ||
                          coreStatus === "reconnecting"
                        ? "warning"
                        : "muted"
                  }
                />
                <span className="truncate">
                  {coreStatus === "connected"
                    ? "Core 已连接"
                    : coreStatus === "connecting" ||
                        coreStatus === "reconnecting"
                      ? "服务连接中"
                      : "预览模式"}
                </span>
              </span>
              <Kbd>⌘,</Kbd>
            </div>
          </aside>

          {/* Right Main Content / Secondary Form View */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
            {/* Fixed Right Header */}
            <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-5">
              {subpage ? (
                <div className="flex min-w-0 items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="-ml-1.5 h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => setSubpage(null)}
                  >
                    <ArrowLeftIcon className="size-3.5" />
                    <span>{subpageBackLabel}</span>
                  </Button>
                  <span className="text-muted-foreground/40">/</span>
                  <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                    {subpageTitle}
                  </span>
                </div>
              ) : (
                <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                  {activeTabMeta?.label ?? "应用设置"}
                </span>
              )}

              <div className="flex shrink-0 items-center gap-1.5">
                {!subpage && tab === "models" && isCoreConnected && (
                  <Button
                    size="xs"
                    className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                    onClick={openCreateProvider}
                  >
                    <PlusIcon className="size-3.5" />
                    <span>新增服务商</span>
                  </Button>
                )}

                <DialogClose
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="hidden size-7 rounded-lg text-muted-foreground hover:text-foreground sm:inline-flex"
                      aria-label="关闭应用设置"
                    />
                  }
                >
                  <XIcon className="size-3.5" />
                </DialogClose>
              </div>
            </header>

            {/* Secondary Subpages (in-dialog navigation, no stacked modals) */}
            {subpage?.kind === "connector-auth" ? (
              <ConnectorAuthForm
                key={subpage.connectorId}
                connectorId={subpage.connectorId}
                layout="page"
                onCancel={() => setSubpage(null)}
              />
            ) : subpage?.kind === "whatsapp-qr" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex-1 overflow-y-auto px-6 py-5">
                  <div className="mx-auto flex max-w-[460px] flex-col gap-4">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      打开手机 WhatsApp → 已关联设备 → 关联新设备，扫描下方二维码。会话密钥仅保存在本地受限目录，发信 100% 需人工确认。
                    </p>
                    <WhatsAppQrPanel
                      active={open && subpage.kind === "whatsapp-qr"}
                      onGoToScopes={() => closeAndNavigate("scopes")}
                    />
                  </div>
                </div>
                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-surface/60 px-6 py-3">
                  {coreStatus === "connected" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void connectWhatsApp(true)}
                    >
                      重新扫码
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setSubpage(null)}
                  >
                    完成并返回
                  </Button>
                </div>
              </div>
            ) : subpage?.kind === "model-provider" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveProvider();
                }}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="flex-1 overflow-y-auto px-6 py-5">
                  <div className="flex max-w-[520px] flex-col gap-3.5">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      API Key 会保存在本机的加密凭据存储中，不会上传至第三方中转服务。
                    </p>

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
                        {form.kind === "openai_compatible"
                          ? "（必填）"
                          : "（可选）"}
                      </Label>
                      <Input
                        id="provider-base-url"
                        value={form.baseUrl}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            baseUrl: e.target.value,
                          }))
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
                          setForm((prev) => ({
                            ...prev,
                            apiKey: e.target.value,
                          }))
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
                      <ModelIdCombobox
                        id="provider-test-model"
                        value={form.testModelId}
                        kind={form.kind}
                        providerId={form.id}
                        baseUrl={form.baseUrl}
                        apiKey={form.apiKey}
                        onChange={(nextModel) =>
                          setForm((prev) => ({
                            ...prev,
                            testModelId: nextModel,
                          }))
                        }
                        placeholder="选择或输入模型 ID"
                        className="w-full"
                      />
                    </div>

                    {formTestResult && (
                      <div
                        className={cn(
                          "flex items-start gap-2 rounded-lg px-3 py-2 text-xs",
                          formTestResult.ok
                            ? "bg-success/10 text-success-foreground"
                            : "bg-destructive/10 text-destructive-foreground",
                        )}
                      >
                        {formTestResult.ok ? (
                          <>
                            <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0" />
                            <span>
                              连接成功（{formTestResult.modelId}，耗时{" "}
                              {formTestResult.latencyMs}ms，返回：
                              {formTestResult.replyPreview}）
                            </span>
                          </>
                        ) : (
                          <>
                            <XCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                            <span className="break-all">
                              {formTestResult.error}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-surface/60 px-6 py-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSubpage(null)}
                  >
                    取消
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={testingForm}
                    onClick={() => void handleTestInForm()}
                  >
                    {testingForm ? (
                      <>
                        <Spinner className="mr-1.5 size-3.5" />
                        <span>测试中…</span>
                      </>
                    ) : (
                      "测试连接"
                    )}
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={savingProvider || !form.name.trim()}
                  >
                    {savingProvider ? "保存中…" : "保存配置"}
                  </Button>
                </div>
              </form>
            ) : (
              /* Primary Settings List Views */
              <div className="flex-1 overflow-y-auto px-6 py-5">
                <div className="flex flex-col gap-5">
                  {tab === "accounts" && (
                    <>
                      <div>
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                          外部连接账号（全局授权）
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          在这里完成一次账号连接，之后再到各空间的「数据源」勾选要关注的资源范围。
                        </p>
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {connectors.map((c) => {
                          const liveAccounts = isCoreConnected
                            ? connectorAccounts.filter(
                                (a) => a.connectorId === c.id,
                              )
                            : [];
                          const isPollSupported =
                            c.id === "github" ||
                            c.id === "asana" ||
                            c.id === "email" ||
                            c.id === "mcp-bridge";
                          const isWhatsApp = c.id === "whatsapp";
                          const waAccount = isWhatsApp
                            ? liveAccounts[0]
                            : undefined;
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
                                    <div className="min-w-0">
                                      <div className="truncate text-sm font-semibold text-foreground">
                                        {c.name}
                                      </div>
                                      <div className="truncate text-xs text-muted-foreground">
                                        {c.mode}
                                      </div>
                                    </div>
                                  </div>
                                  <Badge
                                    variant="secondary"
                                    className={cn(
                                      "h-5 shrink-0 rounded-md px-2 text-xs font-medium",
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
                                          onClick={() =>
                                            setConfirmDeleteAccount(acc)
                                          }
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
                                    onClick={() =>
                                      setSubpage({ kind: "whatsapp-qr" })
                                    }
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
                                        onClick={() =>
                                          closeAndNavigate("scopes")
                                        }
                                      >
                                        分配范围
                                      </Button>
                                    )}
                                    <Button
                                      variant={
                                        liveConnected ? "outline" : "default"
                                      }
                                      size="xs"
                                      className="h-[26px] rounded-lg px-2.5 text-xs"
                                      onClick={() =>
                                        setSubpage({
                                          kind: "connector-auth",
                                          connectorId:
                                            c.id as AuthDialogConnectorId,
                                        })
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
                                    onClick={() => closeAndNavigate("scopes")}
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
                      <div>
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                          模型服务商与路由
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          为日常对话、深度分析和后台任务选择服务商与模型。
                        </p>
                      </div>

                      {justConfiguredModel && (
                        <div className="flex items-center justify-between gap-3 rounded-xl bg-success/10 px-4 py-2.5 text-xs text-success-foreground">
                          <div className="flex items-center gap-2">
                            <CheckCircle2Icon className="size-4 shrink-0" />
                            <span>
                              模型凭据已加密保存，现在可以回到空间直接与 Lila 对话。
                            </span>
                          </div>
                          <Button
                            size="xs"
                            className="h-7 shrink-0 rounded-lg px-2.5 text-xs"
                            onClick={() => {
                              setJustConfiguredModel(false);
                              closeAndNavigate("chat");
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
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                              {modelSettings.providers.map((provider) => {
                                const testResult =
                                  providerTestResults[provider.id];
                                const isTesting =
                                  testingProviderId === provider.id;
                                return (
                                  <div
                                    key={provider.id}
                                    className="flex flex-col justify-between gap-3 rounded-xl bg-surface p-4"
                                  >
                                    <div className="flex flex-col gap-2">
                                      <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                          <div className="truncate text-sm font-semibold text-foreground">
                                            {provider.name}
                                          </div>
                                          <div className="truncate font-mono text-xs text-muted-foreground">
                                            {provider.baseUrl || provider.kind}
                                          </div>
                                        </div>
                                        <Badge
                                          variant="secondary"
                                          className={cn(
                                            "h-5 shrink-0 rounded-md px-2 text-xs font-medium",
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
                                            "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs",
                                            testResult.ok
                                              ? "bg-success/10 text-success-foreground"
                                              : "bg-destructive/10 text-destructive-foreground",
                                          )}
                                        >
                                          {testResult.ok ? (
                                            <>
                                              <CheckCircle2Icon className="size-3.5 shrink-0" />
                                              <span className="truncate">
                                                连通正常 · {testResult.modelId}{" "}
                                                ({testResult.latencyMs}ms)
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
                                          variant={
                                            provider.hasSecret
                                              ? "outline"
                                              : "default"
                                          }
                                          className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
                                          onClick={() =>
                                            openEditProvider(provider)
                                          }
                                        >
                                          <KeyRoundIcon className="size-3" />
                                          <span>
                                            {provider.hasSecret
                                              ? "编辑配置"
                                              : "填写 API Key"}
                                          </span>
                                        </Button>
                                        <Button
                                          size="xs"
                                          variant="ghost"
                                          disabled={isTesting}
                                          className="h-[26px] gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                                          onClick={() =>
                                            void handleTestCardProvider(
                                              provider,
                                            )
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
                                          onClick={() =>
                                            setConfirmDeleteProvider(provider)
                                          }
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
                                <div className="text-sm font-medium text-foreground">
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
                                <div className="text-sm font-medium text-foreground">
                                  {p.label}
                                </div>
                                <div className="mt-0.5 text-xs text-muted-foreground">
                                  {p.desc}
                                </div>
                              </div>
                              <Badge
                                variant="secondary"
                                className="h-5 rounded-md bg-background px-2 text-xs font-medium text-muted-foreground ring-1 ring-border"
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
                      <div>
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                          外观与本地服务
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          个性化界面显示模式，并查看本地后台服务的运行状态。所有数据仅保存在你的本机。
                        </p>
                      </div>

                      <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-foreground">
                              外观主题
                            </div>
                            <div className="text-xs text-muted-foreground">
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
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                            <StatusDot
                              tone={
                                coreStatus === "connected"
                                  ? "success"
                                  : coreStatus === "connecting" ||
                                      coreStatus === "reconnecting"
                                    ? "warning"
                                    : "info"
                              }
                            />
                            <span>本地常驻后台服务（Core）</span>
                          </div>
                          <div className="mt-1 text-xs text-muted-foreground">
                            <span className="select-text font-mono">
                              {coreUrl}
                            </span>{" "}
                            · 关闭桌面窗口后继续保活外部连接与定时汇报
                          </div>
                        </div>
                        <Badge
                          variant="secondary"
                          className={cn(
                            "h-5 shrink-0 rounded-md px-2 text-xs font-medium",
                            coreStatus === "connected"
                              ? "bg-success/10 text-success-foreground"
                              : coreStatus === "connecting" ||
                                  coreStatus === "reconnecting"
                                ? "bg-warning/10 text-warning-foreground"
                                : "bg-info/10 text-info-foreground",
                          )}
                        >
                          {coreStatus === "connected"
                            ? "已连接"
                            : coreStatus === "connecting" ||
                                coreStatus === "reconnecting"
                              ? "连接中"
                              : "预览模式"}
                        </Badge>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDeleteAccount !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmDeleteAccount(null);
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
        onOpenChange={(next) => {
          if (!next) setConfirmDeleteProvider(null);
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
    </>
  );
}
