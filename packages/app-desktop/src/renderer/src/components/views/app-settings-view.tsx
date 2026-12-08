import type {
  ModelProfileBinding,
  ModelProfileKey,
  ModelProviderKind,
  ModelProviderTestResult,
  ModelProviderView,
} from "@lila/protocol";
import {
  CheckCircle2Icon,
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
  useWorkspaceStore,
  type AppSettingsTab,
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
  const dark = useWorkspaceStore((s) => s.dark);
  const connectors = useWorkspaceStore((s) => s.connectors);
  const modelProfiles = useWorkspaceStore((s) => s.modelProfiles);
  const modelSettings = useWorkspaceStore((s) => s.modelSettings);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const coreUrl = useWorkspaceStore((s) => s.coreUrl);
  const setTab = useWorkspaceStore((s) => s.setAppSettingsTab);
  const setView = useWorkspaceStore((s) => s.setView);
  const setDark = useWorkspaceStore((s) => s.setDark);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const upsertModelProvider = useWorkspaceStore((s) => s.upsertModelProvider);
  const deleteModelProvider = useWorkspaceStore((s) => s.deleteModelProvider);
  const testModelProvider = useWorkspaceStore((s) => s.testModelProvider);
  const updateModelProfile = useWorkspaceStore((s) => s.updateModelProfile);
  const startConnectorAuth = useWorkspaceStore((s) => s.startConnectorAuth);
  const deleteConnectorAccount = useWorkspaceStore(
    (s) => s.deleteConnectorAccount,
  );

  const [authDialogConnector, setAuthDialogConnector] = useState<
    null | "github" | "asana" | "email" | "mcp-bridge"
  >(null);
  const [authToken, setAuthToken] = useState("");
  const [authBaseUrl, setAuthBaseUrl] = useState("");
  const [emailPreset, setEmailPreset] = useState("gmail");
  const [emailUser, setEmailUser] = useState("");
  const [emailPass, setEmailPass] = useState("");
  const [emailImapHost, setEmailImapHost] = useState("");
  const [emailSmtpHost, setEmailSmtpHost] = useState("");
  const [mcpTransport, setMcpTransport] = useState<"stdio" | "http">("stdio");
  const [mcpName, setMcpName] = useState("");
  const [mcpCommand, setMcpCommand] = useState("");
  const [mcpArgs, setMcpArgs] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpReadOnlyTools, setMcpReadOnlyTools] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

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

  const openConnectorAuth = (
    connectorId: "github" | "asana" | "email" | "mcp-bridge",
  ) => {
    setAuthToken("");
    setAuthBaseUrl("");
    setEmailPreset("gmail");
    setEmailUser("");
    setEmailPass("");
    setEmailImapHost("");
    setEmailSmtpHost("");
    setMcpTransport("stdio");
    setMcpName("");
    setMcpCommand("");
    setMcpArgs("");
    setMcpUrl("");
    setMcpReadOnlyTools("");
    setAuthDialogConnector(connectorId);
  };

  const handleSubmitConnectorAuth = async () => {
    if (!authDialogConnector) return;
    setAuthSubmitting(true);
    let ok = false;
    if (authDialogConnector === "github") {
      ok = await startConnectorAuth({
        connectorId: "github",
        params: {
          token: authToken.trim(),
          ...(authBaseUrl.trim() ? { baseUrl: authBaseUrl.trim() } : {}),
        },
      });
    } else if (authDialogConnector === "asana") {
      ok = await startConnectorAuth({
        connectorId: "asana",
        params: { token: authToken.trim() },
      });
    } else if (authDialogConnector === "email") {
      ok = await startConnectorAuth({
        connectorId: "email",
        params: {
          preset: emailPreset,
          user: emailUser.trim(),
          pass: emailPass.trim(),
          ...(emailImapHost.trim() ? { imapHost: emailImapHost.trim() } : {}),
          ...(emailSmtpHost.trim() ? { smtpHost: emailSmtpHost.trim() } : {}),
        },
      });
    } else if (authDialogConnector === "mcp-bridge") {
      ok = await startConnectorAuth({
        connectorId: "mcp-bridge",
        displayName: mcpName.trim() ? `MCP · ${mcpName.trim()}` : undefined,
        params: {
          transport: mcpTransport,
          name: mcpName.trim(),
          command: mcpCommand.trim(),
          args: mcpArgs.trim(),
          url: mcpUrl.trim(),
          readOnlyTools: mcpReadOnlyTools.trim(),
        },
      });
    }
    setAuthSubmitting(false);
    if (ok) {
      setAuthDialogConnector(null);
    }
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
      meta: dark ? "深色" : "浅色",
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

  return (
    <div className="flex h-full min-h-0 flex-col">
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

      <div className="grid min-h-0 flex-1 grid-cols-[196px_minmax(0,1fr)]">
        <nav className="flex flex-col gap-0.5 px-2.5 py-3.5 shadow-[inset_-1px_0_0_var(--border)]">
          <div className="px-2.5 pt-0.5 pb-1.5 text-[11px] font-medium text-muted-foreground/75">
            全局应用配置
          </div>
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors",
                  active
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </span>
                <span className="max-w-[76px] truncate text-[11.5px] text-muted-foreground/75">
                  {t.meta}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="overflow-y-auto px-8 py-6">
          <div className="mx-auto flex max-w-[760px] flex-col gap-5">
            {tab === "accounts" && (
              <>
                <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                  <h2 className="text-base font-semibold tracking-tight">
                    外部连接账号（全局授权）
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    账号只需在此全局授权一次（凭据加密存系统钥匙串），再到各空间「数据源」按需勾选范围。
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
                            : "M5 规划中"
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
                                    onClick={() =>
                                      void deleteConnectorAccount(acc.id)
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

                        <div className="flex items-center justify-between">
                          <span className="text-[11.5px] text-muted-foreground/75">
                            钥匙串加密
                          </span>
                          {c.id === "whatsapp" ? (
                            <Button
                              size="xs"
                              className="h-[26px] rounded-lg px-2.5 text-xs"
                              onClick={() => setActiveDialog("qr")}
                            >
                              扫码重连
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
                      基于 Vercel AI SDK 多厂商中立路由：国内优先 DeepSeek 与兼容网关，API Key 加密存入系统钥匙串。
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
                                    onClick={() =>
                                      void deleteModelProvider(provider.id)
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
                      <div className="text-xs font-medium text-muted-foreground">
                        场景路由档位（Model Profiles）
                      </div>
                      {modelSettings.profiles.map((binding) => (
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
                    外观、主题与常驻 Core
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    严格基于 shadcn/ui 标准主题与已批准语义扩展色（对齐 DESIGN.md），本地单机 SQLite + FTS5 持久化。
                  </p>
                </div>

                <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-foreground">
                        外观主题
                      </div>
                      <div className="text-[12.5px] text-muted-foreground">
                        shadcn/ui 标准浅色 / 深色双模式主题
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1 rounded-lg bg-background p-0.5 ring-1 ring-border">
                      <button
                        type="button"
                        onClick={() => setDark(false)}
                        className={cn(
                          "h-[26px] rounded-md px-3 text-xs font-medium transition-colors",
                          !dark
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        浅色
                      </button>
                      <button
                        type="button"
                        onClick={() => setDark(true)}
                        className={cn(
                          "h-[26px] rounded-md px-3 text-xs font-medium transition-colors",
                          dark
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        深色
                      </button>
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
                      本地常驻 Core 进程
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      <span className="select-text font-mono">{coreUrl}</span> · 关闭桌面窗口后继续保活 WhatsApp 与定时汇报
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
      </div>

      {/* External Connector Auth Dialog */}
      <Dialog
        open={authDialogConnector !== null}
        onOpenChange={(open) => {
          if (!open) setAuthDialogConnector(null);
        }}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>
              授权连接{" "}
              {authDialogConnector === "github"
                ? "GitHub"
                : authDialogConnector === "asana"
                  ? "Asana"
                  : authDialogConnector === "mcp-bridge"
                    ? "MCP Server"
                    : "Email 邮箱"}
            </DialogTitle>
            <DialogDescription>
              凭据仅加密存放在本机系统钥匙串中，不会以明文写入数据库。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3 py-1">
            {authDialogConnector === "github" && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="gh-pat" className="text-xs">
                    Personal Access Token (repo / read:user)
                  </Label>
                  <Input
                    id="gh-pat"
                    type="password"
                    value={authToken}
                    onChange={(e) => setAuthToken(e.target.value)}
                    placeholder="ghp_... 或 github_pat_..."
                    className="font-mono text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="gh-base" className="text-xs">
                    API Base URL（可选，默认官方 GitHub）
                  </Label>
                  <Input
                    id="gh-base"
                    value={authBaseUrl}
                    onChange={(e) => setAuthBaseUrl(e.target.value)}
                    placeholder="https://api.github.com"
                    className="font-mono text-xs"
                  />
                </div>
              </>
            )}

            {authDialogConnector === "asana" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="asana-pat" className="text-xs">
                  Asana Personal Access Token
                </Label>
                <Input
                  id="asana-pat"
                  type="password"
                  value={authToken}
                  onChange={(e) => setAuthToken(e.target.value)}
                  placeholder="2/1234567890..."
                  className="font-mono text-xs"
                />
              </div>
            )}

            {authDialogConnector === "mcp-bridge" && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="mcp-name" className="text-xs">
                    服务名称
                  </Label>
                  <Input
                    id="mcp-name"
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    placeholder="例如：公司工单 MCP / Linear"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="mcp-transport" className="text-xs">
                    传输协议
                  </Label>
                  <NativeSelect
                    id="mcp-transport"
                    value={mcpTransport}
                    onChange={(e) =>
                      setMcpTransport(e.target.value as "stdio" | "http")
                    }
                    className="w-full"
                  >
                    <NativeSelectOption value="stdio">
                      标准本地进程（stdio）
                    </NativeSelectOption>
                    <NativeSelectOption value="http">
                      远程 Streamable HTTP
                    </NativeSelectOption>
                  </NativeSelect>
                </div>
                {mcpTransport === "stdio" ? (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="mcp-cmd" className="text-xs">
                        启动命令（command）
                      </Label>
                      <Input
                        id="mcp-cmd"
                        value={mcpCommand}
                        onChange={(e) => setMcpCommand(e.target.value)}
                        placeholder="npx 或 node"
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="mcp-args" className="text-xs">
                        启动参数（空格分隔或 JSON 数组）
                      </Label>
                      <Input
                        id="mcp-args"
                        value={mcpArgs}
                        onChange={(e) => setMcpArgs(e.target.value)}
                        placeholder="-y @modelcontextprotocol/server-filesystem /tmp"
                        className="font-mono text-xs"
                      />
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="mcp-url" className="text-xs">
                      MCP Server URL
                    </Label>
                    <Input
                      id="mcp-url"
                      value={mcpUrl}
                      onChange={(e) => setMcpUrl(e.target.value)}
                      placeholder="https://mcp.example.com/mcp"
                      className="font-mono text-xs"
                    />
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="mcp-ro" className="text-xs">
                    只读工具白名单（可选，逗号分隔；其余一律走待拍板确认卡片）
                  </Label>
                  <Input
                    id="mcp-ro"
                    value={mcpReadOnlyTools}
                    onChange={(e) => setMcpReadOnlyTools(e.target.value)}
                    placeholder="get_status, list_projects"
                    className="font-mono text-xs"
                  />
                </div>
              </>
            )}

            {authDialogConnector === "email" && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="email-preset" className="text-xs">
                    邮箱服务商预设
                  </Label>
                  <NativeSelect
                    id="email-preset"
                    value={emailPreset}
                    onChange={(e) => setEmailPreset(e.target.value)}
                    className="w-full"
                  >
                    <NativeSelectOption value="gmail">
                      Gmail (imap.gmail.com)
                    </NativeSelectOption>
                    <NativeSelectOption value="outlook">
                      Outlook / Office 365
                    </NativeSelectOption>
                    <NativeSelectOption value="qq_exmail">
                      腾讯企业邮 (imap.exmail.qq.com)
                    </NativeSelectOption>
                    <NativeSelectOption value="aliyun">
                      阿里企业邮 (imap.qiye.aliyun.com)
                    </NativeSelectOption>
                    <NativeSelectOption value="netease">
                      网易邮箱 (imap.163.com)
                    </NativeSelectOption>
                    <NativeSelectOption value="custom">
                      自定义 IMAP / SMTP
                    </NativeSelectOption>
                  </NativeSelect>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="email-user" className="text-xs">
                    邮箱账号
                  </Label>
                  <Input
                    id="email-user"
                    value={emailUser}
                    onChange={(e) => setEmailUser(e.target.value)}
                    placeholder="you@company.com"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="email-pass" className="text-xs">
                    应用专用密码 / 授权码
                  </Label>
                  <Input
                    id="email-pass"
                    type="password"
                    value={emailPass}
                    onChange={(e) => setEmailPass(e.target.value)}
                    placeholder="应用专用密码"
                    className="font-mono text-xs"
                  />
                </div>
                {emailPreset === "custom" && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="email-imap" className="text-xs">
                        IMAP 主机
                      </Label>
                      <Input
                        id="email-imap"
                        value={emailImapHost}
                        onChange={(e) => setEmailImapHost(e.target.value)}
                        placeholder="imap.example.com"
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="email-smtp" className="text-xs">
                        SMTP 主机
                      </Label>
                      <Input
                        id="email-smtp"
                        value={emailSmtpHost}
                        onChange={(e) => setEmailSmtpHost(e.target.value)}
                        placeholder="smtp.example.com"
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setAuthDialogConnector(null)}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={authSubmitting}
              onClick={() => void handleSubmitConnectorAuth()}
            >
              {authSubmitting ? (
                <>
                  <Spinner className="mr-1.5 size-3.5" />
                  <span>验证并连接…</span>
                </>
              ) : (
                "验证并保存"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Model Provider Create / Edit Dialog */}
      <Dialog open={providerDialogOpen} onOpenChange={setProviderDialogOpen}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>
              {form.id ? `配置模型服务商 · ${form.name}` : "新增模型服务商"}
            </DialogTitle>
            <DialogDescription>
              API Key 将加密保存在系统钥匙串中，不落明文到数据库。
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
              <Input
                id="provider-api-key"
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, apiKey: e.target.value }))
                }
                placeholder={
                  form.hasExistingSecret
                    ? "已保存在钥匙串，留空则保持不变"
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
    </div>
  );
}
