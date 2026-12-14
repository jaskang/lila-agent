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
  BlocksIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  KeyRoundIcon,
  LayersIcon,
  PlugIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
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
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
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
import { SHORTCUTS } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import {
  type AppSettingsTab,
  type ChannelIcon,
  type ThemeMode,
  useActiveSpace,
  useWorkspaceStore,
} from "@/store/workspace-store";

interface AccountServiceSpec {
  id: "whatsapp" | AuthDialogConnectorId;
  name: string;
  desc: string;
  icon: ChannelIcon;
  multiAccount: boolean;
}

const ACCOUNT_SERVICES: AccountServiceSpec[] = [
  {
    id: "whatsapp",
    name: "WhatsApp",
    desc: "同步指定群聊与联系人消息",
    icon: "whatsapp",
    multiAccount: false,
  },
  {
    id: "email",
    name: "Email 邮箱",
    desc: "同步收件箱并起草回复",
    icon: "mail",
    multiAccount: true,
  },
  {
    id: "github",
    name: "GitHub",
    desc: "关注仓库 Issue、PR 与代码评审",
    icon: "github",
    multiAccount: true,
  },
  {
    id: "asana",
    name: "Asana",
    desc: "同步项目任务与截止进度",
    icon: "asana",
    multiAccount: true,
  },
];

function stripConnectorPrefix(displayName: string): string {
  const sep = displayName.indexOf(" · ");
  if (sep > 0 && sep + 3 < displayName.length) {
    return displayName.slice(sep + 3).trim();
  }
  return displayName;
}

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

function ModelProfileRow({
  binding,
  providers,
  disabled,
  onSave,
}: {
  binding: ModelProfileBinding;
  providers: ModelProviderView[];
  disabled: boolean;
  onSave: (providerId: string, modelId: string) => Promise<boolean>;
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
    if (!(await onSave(nextProviderId, trimmed))) {
      setProviderId(binding.providerId);
      setModelId(binding.modelId);
    }
    setSaving(false);
  };

  const handleProviderChange = async (nextProviderId: string) => {
    setProviderId(nextProviderId);
    const nextProvider = providers.find((p) => p.id === nextProviderId);
    const nextModel = modelId.trim() || binding.modelId;

    if (nextProvider) {
      setSaving(true);
      const res = await listModelProviderModels({
        providerId: nextProvider.id,
        kind: nextProvider.kind,
        baseUrl: nextProvider.baseUrl,
      });
      if (!res.models.some((m) => m.id === nextModel)) {
        setModelId("");
        setSaving(false);
        return;
      }
      await commit(nextProviderId, nextModel);
      return;
    }

    await commit(nextProviderId, nextModel);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3">
      <div className="min-w-[160px] flex-1">
        <div className="text-sm font-medium text-foreground">{meta.label}</div>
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

        {!modelId && !saving && (
          <span className="text-xs text-warning-foreground">
            请选择模型后生效，当前仍使用 {binding.modelId}
          </span>
        )}
        {saving && <Spinner className="size-3.5 shrink-0 text-muted-foreground" />}
      </div>
    </div>
  );
}

export function AppSettingsView() {
  const activeSpace = useActiveSpace();
  const tab = useWorkspaceStore((s) => s.appSettingsTab);
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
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

  // Single-layer modal states (no nested dialog-in-dialog)
  const [authDialogConnector, setAuthDialogConnector] =
    useState<AuthDialogConnectorId | null>(null);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [providerDialogOpen, setProviderDialogOpen] = useState(false);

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

  const isCoreConnected = coreStatus === "connected" && modelSettings !== null;

  const configuredLeadProvider = modelSettings
    ? modelSettings.providers.find(
        (p) =>
          p.id ===
          modelSettings.profiles.find((b) => b.profile === "lead")?.providerId,
      )
    : undefined;

  const closeAndNavigate = (targetView: "chat" | "scopes") => {
    setOpen(false);
    setView(targetView);
  };

  const manageScopes = (acc: { id: string; connectorId: string }) => {
    useWorkspaceStore.setState({
      scopeTarget: { spaceId: activeSpace.id, accountId: acc.id, connectorId: acc.connectorId },
    });
    closeAndNavigate("scopes");
  };
  const nonMcpAccounts =
    isCoreConnected || coreStatus === "standalone"
      ? connectorAccounts.filter((a) => a.connectorId !== "mcp-bridge")
      : [];
  const mcpAccounts =
    isCoreConnected || coreStatus === "standalone"
      ? connectorAccounts.filter((a) => a.connectorId === "mcp-bridge")
      : [];

  const tabs: {
    id: AppSettingsTab;
    label: string;
    icon: typeof PlugIcon;
    meta?: number;
  }[] = [
    {
      id: "accounts",
      label: "连接账号",
      icon: PlugIcon,
      meta: isCoreConnected
        ? nonMcpAccounts.length
        : connectors.filter((c) => c.tone !== "muted").length,
    },
    {
      id: "tools",
      label: "工具与技能",
      icon: BlocksIcon,
      meta: mcpAccounts.length > 0 ? mcpAccounts.length : undefined,
    },
    {
      id: "models",
      label: "模型设置",
      icon: LayersIcon,
    },
    {
      id: "appearance",
      label: "外观与通用",
      icon: SlidersHorizontalIcon,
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
    setProviderDialogOpen(true);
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
    setProviderDialogOpen(true);
  };

  const original = modelSettings?.providers.find((p) => p.id === form.id);
  const changedTarget = original && (original.kind !== form.kind ||
    (original.baseUrl ?? "") !== form.baseUrl.trim());
  const requiresNewKey = Boolean(changedTarget && original?.hasSecret && !form.apiKey.trim());
  const handleKindChange = (nextKind: ModelProviderKind) => {
    const preset = PROVIDER_KIND_OPTIONS.find((o) => o.kind === nextKind);
    setForm((prev) => ({
      ...prev,
      kind: nextKind,
      apiKey: "",
      hasExistingSecret: false,
      name: prev.id ? prev.name : preset?.defaultName ?? prev.name,
      baseUrl: preset?.defaultBaseUrl ?? "",
      testModelId: "",
    }));
    setFormTestResult(null);
  };

  const handleSaveProvider = async () => {
    if (!form.name.trim() || requiresNewKey || savingProvider || testingForm) return;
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
      setProviderTestResults({});
      setProviderDialogOpen(false);
      if (hadNoSecret) {
        setJustConfiguredModel(true);
      }
    }
  };

  const handleTestInForm = async () => {
    setTestingForm(true);
    setFormTestResult(null);
    const result = await testModelProvider({
      providerId: changedTarget ? undefined : form.id,
      kind: form.kind,
      baseUrl: form.baseUrl.trim() || undefined,
      apiKey: form.apiKey.trim() || undefined,
      modelId: form.testModelId.trim() || undefined,
    });
    setTestingForm(false);
    setFormTestResult(result);
  };

  const handleTestCardProvider = async (provider: ModelProviderView) => {
    setTestingProviderId(provider.id);
    const boundProfile = modelSettings?.profiles.find(
      (b) => b.providerId === provider.id,
    );
    const result = await testModelProvider({
      providerId: provider.id,
      modelId: boundProfile?.modelId,
    });
    setTestingProviderId(null);
    setProviderTestResults((prev) => ({ ...prev, [provider.id]: result }));
  };

  const themeOptions: Array<{ mode: ThemeMode; label: string }> = [
    { mode: "system", label: "跟随系统" },
    { mode: "light", label: "浅色" },
    { mode: "dark", label: "深色" },
  ];

  const activeTabMeta = tabs.find((t) => t.id === tab) ?? tabs[0];

  const openServiceAuth = (svcId: AccountServiceSpec["id"]) => {
    if (svcId === "whatsapp") {
      setQrDialogOpen(true);
    } else {
      setAuthDialogConnector(svcId);
    }
  };

  return (
    <>
      <div
        className={cn(
          "lila-panes-grid subview min-h-0 flex-1 px-1.5 pb-1.5",
          leftClosed && "left-closed",
        )}
      >
        {/* Left Settings Navigation Pane */}
        <nav
          aria-label="应用设置导航"
          inert={leftClosed}
          className="lila-pane lila-left-pane flex min-h-0 min-w-0 flex-col overflow-hidden transition-opacity duration-150"
        >
          <div className="shrink-0 p-2 shadow-[inset_0_-1px_0_var(--border)]">
            <button
              type="button"
              aria-label={`返回 ${activeSpace.name}`}
              title={`返回 ${activeSpace.name}`}
              onClick={() => setOpen(false)}
              className="lila-nav-btn flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/55 active:scale-[0.98]"
            >
              <ArrowLeftIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="lila-nav-hide-rail truncate">
                返回 {activeSpace.name}
              </span>
            </button>
          </div>

          <div className="lila-nav-section flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-2.5">
            <div className="lila-nav-hide-rail px-2.5 pt-0.5 pb-1.5 text-xs font-medium text-muted-foreground">
              应用设置
            </div>
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  title={t.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "lila-nav-btn flex min-h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors active:scale-[0.98]",
                    active
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon className="size-4 shrink-0" />
                    <span className="lila-nav-hide-rail truncate">
                      {t.label}
                    </span>
                  </span>
                  {typeof t.meta === "number" && (
                    <span className="lila-nav-hide-rail max-w-[68px] shrink-0 truncate text-xs text-muted-foreground/75 tabular-nums">
                      {t.meta}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="lila-nav-hide-rail flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5 text-xs text-muted-foreground shadow-[inset_0_1px_0_var(--border)]">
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
                    ? "连接中…"
                    : "预览模式"}
              </span>
            </span>
            <Kbd>{SHORTCUTS.settings()}</Kbd>
          </div>
        </nav>

        {/* Right Main Settings Canvas */}
        <main className="lila-pane flex min-h-0 min-w-0 flex-col overflow-hidden">
          <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
            <span className="text-base font-semibold tracking-tight text-foreground">
              {activeTabMeta?.label ?? "应用设置"}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {tab === "tools" && isCoreConnected && (
                <Button
                  size="xs"
                  className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                  onClick={() => setAuthDialogConnector("mcp-bridge")}
                >
                  <PlusIcon className="size-3.5" />
                  <span>添加 MCP</span>
                </Button>
              )}
              {tab === "models" && isCoreConnected && (
                <Button
                  size="xs"
                  className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                  onClick={openCreateProvider}
                >
                  <PlusIcon className="size-3.5" />
                  <span>新增服务商</span>
                </Button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-8 py-6">
            <div className="mx-auto flex max-w-[740px] flex-col gap-5">
              {tab === "accounts" && (() => {
                const serviceById = new Map(
                  ACCOUNT_SERVICES.map((svc) => [svc.id, svc]),
                );
                const connectedRows = nonMcpAccounts;
                const connectedIds = new Set(
                  connectedRows.map((a) => a.connectorId),
                );
                const addableServices = ACCOUNT_SERVICES.filter(
                  (svc) => svc.multiAccount || !connectedIds.has(svc.id),
                ).sort((a, b) => {
                  const aConn = connectedIds.has(a.id) ? 1 : 0;
                  const bConn = connectedIds.has(b.id) ? 1 : 0;
                  return aConn - bConn;
                });

                return (
                  <>
                    <p className="text-xs text-muted-foreground">
                      全局授权一次，在各空间「连接」中按需勾选关注范围。
                    </p>

                    {connectedRows.length > 0 && (
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
                          <span>已连接</span>
                          <span className="tabular-nums text-muted-foreground/75">
                            {connectedRows.length}
                          </span>
                        </div>
                        <div className="divide-y divide-border/70 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
                          {connectedRows.map((acc) => {
                            const svc = serviceById.get(
                              acc.connectorId as AccountServiceSpec["id"],
                            );
                            const isWhatsApp = acc.connectorId === "whatsapp";
                            const isOnline = acc.authState === "connected";
                            const statusTone = isOnline
                              ? "success"
                              : acc.authState === "reauth_required"
                                ? "warning"
                                : "destructive";
                            const statusText = isOnline
                              ? isWhatsApp
                                ? "在线"
                                : "已连接"
                              : acc.authState === "reauth_required"
                                ? "需重新授权"
                                : "连接异常";
                            const cleanName = stripConnectorPrefix(
                              acc.displayName,
                            );

                            return (
                              <div
                                key={acc.id}
                                className="group/row flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <span
                                    className={cn(
                                      "inline-flex size-8 shrink-0 items-center justify-center rounded-lg",
                                      isWhatsApp
                                        ? "bg-success/10 text-success-foreground"
                                        : "bg-background text-foreground ring-1 ring-border/80",
                                    )}
                                  >
                                    <ChannelGlyph icon={svc?.icon ?? "plug"} />
                                  </span>
                                  <div className="min-w-0">
                                    <div className="truncate text-sm font-medium text-foreground">
                                      {cleanName}
                                    </div>
                                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                      <span>{svc?.name ?? acc.connectorId}</span>
                                      <span className="text-muted-foreground/40">
                                        ·
                                      </span>
                                      <span className="inline-flex items-center gap-1">
                                        <StatusDot tone={statusTone} />
                                        <span>{statusText}</span>
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  <Button
                                    variant="ghost"
                                    size="xs"
                                    className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                                    onClick={() => manageScopes(acc)}
                                  >
                                    为{activeSpace.name}选择范围
                                  </Button>
                                  {isWhatsApp && (
                                    <Button
                                      variant="outline"
                                      size="xs"
                                      className="h-7 rounded-lg px-2.5 text-xs"
                                      onClick={() => setQrDialogOpen(true)}
                                    >
                                      重连
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label={`移除 ${cleanName}`}
                                    title="移除账号"
                                    onClick={() => setConfirmDeleteAccount(acc)}
                                    className="size-7 rounded-lg text-muted-foreground opacity-0 transition-opacity hover:text-destructive-foreground group-hover/row:opacity-100 focus-visible:opacity-100"
                                  >
                                    <Trash2Icon className="size-3.5" />
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col gap-1.5">
                      <div className="px-1 text-xs font-medium text-muted-foreground">
                        {connectedRows.length > 0 ? "添加服务" : "可连接服务"}
                      </div>
                      <div className="divide-y divide-border/70 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
                        {addableServices.map((svc) => {
                          const alreadyHas = connectedIds.has(svc.id);
                          return (
                            <div
                              key={svc.id}
                              className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border/80">
                                  <ChannelGlyph icon={svc.icon} />
                                </span>
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium text-foreground">
                                    {svc.name}
                                  </div>
                                  <div className="truncate text-xs text-muted-foreground">
                                    {svc.desc}
                                  </div>
                                </div>
                              </div>
                              <Button
                                variant={alreadyHas ? "ghost" : "outline"}
                                size="xs"
                                className="h-7 shrink-0 rounded-lg px-2.5 text-xs"
                                onClick={() => openServiceAuth(svc.id)}
                              >
                                {alreadyHas ? "新增账号" : "连接"}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                );
              })()}

              {tab === "tools" && (
                <>
                  <p className="text-xs text-muted-foreground">
                    全局管理外部扩展工具与可复用技能，各空间可按需启用。
                  </p>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
                      <span>MCP 工具</span>
                      {mcpAccounts.length > 0 && (
                        <span className="tabular-nums text-muted-foreground/75">
                          {mcpAccounts.length}
                        </span>
                      )}
                    </div>

                    {mcpAccounts.length > 0 ? (
                      <div className="divide-y divide-border/70 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
                        {mcpAccounts.map((acc) => {
                          const cleanName = stripConnectorPrefix(acc.displayName);
                          const isOnline = acc.authState === "connected";
                          return (
                            <div
                              key={acc.id}
                              className="group/row flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/45"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-foreground ring-1 ring-border/80">
                                  <ChannelGlyph icon="plug" />
                                </span>
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium text-foreground">
                                    {cleanName}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                    <span>MCP</span>
                                    <span className="text-muted-foreground/40">
                                      ·
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                      <StatusDot
                                        tone={
                                          isOnline
                                            ? "success"
                                            : acc.authState === "reauth_required"
                                              ? "warning"
                                              : "destructive"
                                        }
                                      />
                                      <span>
                                        {isOnline
                                          ? "已连接"
                                          : acc.authState === "reauth_required"
                                            ? "需重新授权"
                                            : "连接异常"}
                                      </span>
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                                  onClick={() => manageScopes(acc)}
                                >
                                  管理范围
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={`移除 ${cleanName}`}
                                  title="移除 MCP"
                                  onClick={() => setConfirmDeleteAccount(acc)}
                                  className="size-7 rounded-lg text-muted-foreground opacity-0 transition-opacity hover:text-destructive-foreground group-hover/row:opacity-100 focus-visible:opacity-100"
                                >
                                  <Trash2Icon className="size-3.5" />
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3 ring-1 ring-border/70">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border/80">
                            <ChannelGlyph icon="plug" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-foreground">
                              暂未添加 MCP 服务
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              接入远程或本机工具，扩展浏览器、文档、数据库等能力
                            </div>
                          </div>
                        </div>
                        <Button
                          variant="outline"
                          size="xs"
                          className="h-7 shrink-0 rounded-lg px-2.5 text-xs"
                          onClick={() => setAuthDialogConnector("mcp-bridge")}
                        >
                          添加 MCP
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground">
                      <span>技能（Skills）</span>
                      <Badge
                        variant="secondary"
                        className="h-[18px] rounded-md bg-surface px-1.5 text-[11px] font-normal text-muted-foreground ring-1 ring-border/70"
                      >
                        即将支持
                      </Badge>
                    </div>
                    <div className="flex items-center gap-3 rounded-xl bg-surface/60 px-4 py-3 ring-1 ring-border/60">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border/80">
                        <SparklesIcon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-foreground">
                          可复用的专业工作流与规范
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          后续可在此统一管理全局技能，与 MCP 工具配套使用
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {tab === "models" && (
                <>
                  {justConfiguredModel && (
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-success/10 px-4 py-2.5 text-xs text-success-foreground">
                      <div className="flex items-center gap-2">
                        <CheckCircle2Icon className="size-4 shrink-0" />
                        <span>密钥已保存，可测试连接。</span>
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
                      <div className="flex flex-col gap-2">
                        <div className="px-1 text-xs font-medium text-muted-foreground">
                          模型服务商与凭据{configuredLeadProvider && " · 对话使用 " + configuredLeadProvider.name}
                        </div>
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {modelSettings.providers.map((provider) => {
                            const testResult = providerTestResults[provider.id];
                            const isTesting = testingProviderId === provider.id;
                            return (
                              <div
                                key={provider.id}
                                className="flex flex-col justify-between gap-3 rounded-xl bg-surface p-4 ring-1 ring-border/70"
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
                                      variant={
                                        provider.hasSecret
                                          ? "outline"
                                          : "default"
                                      }
                                      className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
                                      onClick={() => openEditProvider(provider)}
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
                          className="flex w-full items-center justify-between rounded-xl bg-surface px-4 py-3 text-left ring-1 ring-border/70 transition-colors hover:bg-muted/70"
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
                                return updateModelProfile({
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
                <div className="divide-y divide-border/70 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                    <div>
                      <div className="text-sm font-medium text-foreground">
                        外观主题
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        浅色、深色或跟随操作系统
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

                  <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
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
                        <span>本地后台服务（Core）</span>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        <span className="select-text font-mono">{coreUrl}</span>{" "}
                        · 关闭窗口后继续保活外部连接与定时汇报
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
                </div>
              )}
            </div>
          </div>
        </main>
      </div>

      {/* Single-layer Connector & MCP Auth Dialog */}
      <ConnectorAuthDialog
        connectorId={authDialogConnector}
        onConnected={manageScopes}
        onClose={() => setAuthDialogConnector(null)}
      />

      {/* Single-layer WhatsApp QR Dialog */}
      <Dialog open={qrDialogOpen} onOpenChange={setQrDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-base">连接个人 WhatsApp</DialogTitle>
            <DialogDescription className="text-xs">
              打开手机 WhatsApp → 已关联设备 → 关联新设备，扫描下方二维码。
            </DialogDescription>
          </DialogHeader>

          <WhatsAppQrPanel
            active={qrDialogOpen}
            onGoToScopes={() => {
              setQrDialogOpen(false);
              manageScopes({
                id: useWorkspaceStore.getState().whatsappAuth.accountId ?? "",
                connectorId: "whatsapp",
              });
            }}
          />

          <DialogFooter className="gap-2">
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
              onClick={() => setQrDialogOpen(false)}
            >
              完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Single-layer Model Provider Dialog */}
      <Dialog
        open={providerDialogOpen}
        onOpenChange={(nextOpen) => {
          setProviderDialogOpen(nextOpen);
          if (!nextOpen) setFormTestResult(null);
        }}
      >
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-base">
              {form.id ? `编辑服务商 · ${form.name}` : "新增模型服务商"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              API Key 仅加密保存在本机。
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveProvider();
            }}
            className="flex flex-col gap-3.5"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="provider-kind" className="text-xs">
                服务商类型
              </Label>
              <NativeSelect
                id="provider-kind"
                disabled={testingForm || savingProvider}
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
                disabled={testingForm || savingProvider}
                value={form.baseUrl}
                onChange={(e) => {
                  setFormTestResult(null);
                  setForm((prev) => ({ ...prev, baseUrl: e.target.value, apiKey: "" }));
                }}
                placeholder="https://api.deepseek.com"
                className="font-mono text-xs"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="provider-api-key" className="text-xs">
                API Key
              </Label>
              <PasswordInput
                key={form.kind + form.baseUrl}
                id="provider-api-key"
                disabled={testingForm || savingProvider}
                autoComplete="off"
                value={form.apiKey}
                onChange={(e) => {
                  setFormTestResult(null);
                  setForm((prev) => ({ ...prev, apiKey: e.target.value }));
                }}
                placeholder={
                  requiresNewKey ? "地址或服务商已变更，请重新填写密钥" : form.hasExistingSecret ? "已有凭据，留空则保留" : "sk-..."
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
                disabled={testingForm || savingProvider}
                value={form.testModelId}
                kind={form.kind}
                providerId={changedTarget ? undefined : form.id}
                baseUrl={form.baseUrl}
                apiKey={form.apiKey}
                onChange={(nextModel) => {
                  setFormTestResult(null);
                  setForm((prev) => ({ ...prev, testModelId: nextModel }));
                }}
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
                    <span className="break-all">{formTestResult.error}</span>
                  </>
                )}
              </div>
            )}

            <DialogFooter className="gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setProviderDialogOpen(false)}
              >
                取消
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={testingForm || savingProvider || requiresNewKey}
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
                disabled={savingProvider || testingForm || requiresNewKey || !form.name.trim()}
              >
                {savingProvider ? "保存中…" : "保存配置"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDeleteAccount !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmDeleteAccount(null);
        }}
        title="移除连接账号？"
        description={
          confirmDeleteAccount
            ? `移除「${stripConnectorPrefix(confirmDeleteAccount.displayName)}」后，该账号在各空间的连接将停止同步，本地凭据会被清除。`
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
