import type { ConnectorAccountView } from "@lila/protocol";
import {
  ArrowLeftIcon,
  BarChart3Icon,
  BlocksIcon,
  LayersIcon,
  PlugIcon,
  PlusIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import {
  ConnectorAuthDialog,
  type AuthDialogConnectorId,
} from "@/components/overlays/connector-auth-dialog";
import { ModelSettingsPanel } from "./model-settings-panel";
import { ModelUsagePanel } from "./model-usage-panel";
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
import { Kbd } from "@/components/ui/kbd";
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
  const deleteConnectorAccount = useWorkspaceStore(
    (s) => s.deleteConnectorAccount,
  );
  const connectWhatsApp = useWorkspaceStore((s) => s.connectWhatsApp);
  const requestCoreReconnect = useWorkspaceStore((s) => s.requestCoreReconnect);

  // Single-layer modal states (no nested dialog-in-dialog)
  const [authDialogConnector, setAuthDialogConnector] =
    useState<AuthDialogConnectorId | null>(null);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [providerDialogOpen, setProviderDialogOpen] = useState(false);

  const [confirmDeleteAccount, setConfirmDeleteAccount] =
    useState<ConnectorAccountView | null>(null);
  const isCoreConnected = coreStatus === "connected" && modelSettings !== null;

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
      label: "模型与 Agent",
      icon: LayersIcon,
    },
    {
      id: "usage",
      label: "用量与额度",
      icon: BarChart3Icon,
    },
    {
      id: "appearance",
      label: "外观与通用",
      icon: SlidersHorizontalIcon,
    },
  ];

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
                  onClick={() => setProviderDialogOpen(true)}
                >
                  <PlusIcon className="size-3.5" />
                  <span>新增服务商</span>
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="xs"
                className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                onClick={() => setOpen(false)}
              >
                <ArrowLeftIcon className="size-3.5" />
                <span className="max-w-28 truncate">返回 {activeSpace.name}</span>
                <Kbd className="hidden sm:inline-flex">Esc</Kbd>
              </Button>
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
                                    className="size-7 rounded-lg text-muted-foreground opacity-45 transition-opacity hover:text-destructive-foreground group-hover/row:opacity-100 focus-visible:opacity-100"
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
                                  className="size-7 rounded-lg text-muted-foreground opacity-45 transition-opacity hover:text-destructive-foreground group-hover/row:opacity-100 focus-visible:opacity-100"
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
                        className="h-5 rounded-md bg-surface px-1.5 text-xs font-normal text-muted-foreground ring-1 ring-border/70"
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
                  {isCoreConnected && modelSettings ? (
                    <ModelSettingsPanel
                      settings={modelSettings}
                      adding={providerDialogOpen}
                      onAdded={() => setProviderDialogOpen(false)}
                      onOpenUsage={() => setTab("usage")}
                    />
                  ) : (
                    <div className="flex flex-col gap-2">
                      <div className="rounded-xl bg-info/10 px-4 py-2.5 text-xs text-info-foreground">
                        当前为浏览器预览模式，启动桌面应用连接本地 Core 后可登录 ChatGPT、保存 API Key 并测试模型连通性。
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

              {tab === "usage" && (
                <>
                  {isCoreConnected && modelSettings ? (
                    <ModelUsagePanel
                      settings={modelSettings}
                      onOpenModels={() => setTab("models")}
                    />
                  ) : (
                    <div className="rounded-xl bg-info/10 px-4 py-3 text-xs text-info-foreground">
                      当前为浏览器预览模式，启动桌面应用连接本地 Core 后可查看套餐剩余额度、账户余额与本机 Token 调用统计。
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
                    <div className="flex shrink-0 items-center gap-2">
                      {window.lila !== undefined && coreStatus !== "connected" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          className="h-7 gap-1 rounded-lg px-2.5 text-xs"
                          onClick={requestCoreReconnect}
                        >
                          <RefreshCwIcon className="size-3" />
                          <span>重试连接</span>
                        </Button>
                      )}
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

    </>
  );
}
