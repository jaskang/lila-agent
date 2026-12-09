import type { ConnectorAccountView, ScopeDescriptor } from "@lila/protocol";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderPlusIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChannelGlyph } from "@/components/icons/brand-icons";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import {
  ConnectorAuthDialog,
  type AuthDialogConnectorId,
} from "@/components/overlays/connector-auth-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { formatRelativeTime } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  type ChannelIcon,
  type SpaceScope,
  useActiveSpace,
  useWorkspaceStore,
} from "@/store/workspace-store";

interface ToolCatalogItem {
  id: "github" | "email" | "asana" | "whatsapp" | "mcp-bridge";
  name: string;
  icon: ChannelIcon;
  hint: string;
  autoReady: boolean;
}

const TOOL_CATALOG: ToolCatalogItem[] = [
  {
    id: "email",
    name: "Email 邮箱",
    icon: "mail",
    hint: "连上即用 · 自动同步收件箱",
    autoReady: true,
  },
  {
    id: "github",
    name: "GitHub",
    icon: "github",
    hint: "挑选要关注的仓库（PR / Issue）",
    autoReady: false,
  },
  {
    id: "asana",
    name: "Asana",
    icon: "asana",
    hint: "挑选要跟踪的项目任务",
    autoReady: false,
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    icon: "whatsapp",
    hint: "仅关注你勾选的群聊或联系人",
    autoReady: false,
  },
  {
    id: "mcp-bridge",
    name: "MCP 外部工具",
    icon: "plug",
    hint: "连上即用 · 自动启用服务工具",
    autoReady: true,
  },
];

export function ScopesView() {
  const space = useActiveSpace();
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const toggleScope = useWorkspaceStore((s) => s.toggleScope);
  const removeScope = useWorkspaceStore((s) => s.removeScope);
  const updateSpaceScope = useWorkspaceStore((s) => s.updateSpaceScope);
  const bindLocalWorkspace = useWorkspaceStore((s) => s.bindLocalWorkspace);
  const listConnectorAccountScopes = useWorkspaceStore(
    (s) => s.listConnectorAccountScopes,
  );
  const bindExternalScope = useWorkspaceStore((s) => s.bindExternalScope);
  const syncActiveSpaceNow = useWorkspaceStore((s) => s.syncActiveSpaceNow);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);

  const [showManualPath, setShowManualPath] = useState(false);
  const [manualPath, setManualPath] = useState("");
  const [binding, setBinding] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [authDialogConnector, setAuthDialogConnector] =
    useState<AuthDialogConnectorId | null>(null);

  // Inline scope picker for a connected account
  const [pickingAccountId, setPickingAccountId] = useState<string | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const [remoteScopes, setRemoteScopes] = useState<ScopeDescriptor[]>([]);
  const [remoteFilter, setRemoteFilter] = useState("");
  const [urgentKeywords, setUrgentKeywords] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState("all");
  const [bindingAll, setBindingAll] = useState(false);
  const scopeRequest = useRef(0);

  const [editingScopeId, setEditingScopeId] = useState<string | null>(null);
  const [editTopicId, setEditTopicId] = useState("all");
  const [editKeywords, setEditKeywords] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmRemoveScope, setConfirmRemoveScope] = useState<SpaceScope | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!space.lastSyncedAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [space.lastSyncedAt]);

  const lastSyncedLabel = formatRelativeTime(space.lastSyncedAt, nowMs);
  const topicNameById = new Map(space.topics.map((t) => [t.id, t.name]));
  const connectedAccounts = connectorAccounts.filter(
    (account) => account.authState === "connected",
  );
  const pickingAccount =
    connectedAccounts.find((acc) => acc.id === pickingAccountId) ?? null;

  const canSync = space.scopes.some(
    (scope) =>
      scope.enabled &&
      (scope.icon === "github" || scope.icon === "asana" || scope.icon === "mail"),
  );

  const handlePickDirectory = async () => {
    const picked = await window.lila?.pickDirectory?.();
    if (picked) {
      setBinding(true);
      await bindLocalWorkspace(picked);
      setBinding(false);
    }
  };

  const handleBindManual = async () => {
    const path = manualPath.trim();
    if (binding || !path) return;
    setBinding(true);
    if (await bindLocalWorkspace(path)) {
      setManualPath((current) => (current.trim() === path ? "" : current));
      setShowManualPath(false);
    }
    setBinding(false);
  };

  const openScopePicker = async (accountId: string) => {
    const request = ++scopeRequest.current;
    setPickingAccountId(accountId);
    setRemoteScopes([]);
    setRemoteFilter("");
    setRemoteError(false);
    setLoadingRemote(true);
    try {
      const list = await listConnectorAccountScopes(accountId);
      if (scopeRequest.current === request) setRemoteScopes(list);
    } catch {
      if (scopeRequest.current === request) setRemoteError(true);
    } finally {
      if (scopeRequest.current === request) setLoadingRemote(false);
    }
  };

  const handleAccountConnected = (account: ConnectorAccountView) => {
    // Email & MCP auto-bind defaults; for selective connectors, open picker right here
    if (
      account.connectorId === "github" ||
      account.connectorId === "asana" ||
      account.connectorId === "whatsapp"
    ) {
      void openScopePicker(account.id);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    await syncActiveSpaceNow();
    setSyncing(false);
  };

  const startEditScope = (sc: SpaceScope) => {
    setEditingScopeId(sc.id);
    setEditTopicId(sc.topicId ?? "all");
    setEditKeywords((sc.urgentKeywords ?? []).join(", "));
  };

  const commitEditScope = async (scopeId: string) => {
    setSavingEdit(true);
    const ok = await updateSpaceScope(scopeId, {
      topicId: editTopicId === "all" ? null : editTopicId,
      urgentKeywords: editKeywords
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
    });
    setSavingEdit(false);
    if (ok) {
      setEditingScopeId(null);
    }
  };

  const boundExternalIds = new Set(
    space.scopes
      .filter((scope) => scope.accountId === pickingAccount?.id)
      .map((scope) => scope.detail),
  );

  const filteredRemoteScopes = remoteScopes.filter((item) => {
    const q = remoteFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.externalId.toLowerCase().includes(q)
    );
  });

  const unboundFiltered = filteredRemoteScopes.filter(
    (item) => !boundExternalIds.has(item.externalId),
  );

  const handleBindAllFiltered = async () => {
    if (!pickingAccount || unboundFiltered.length === 0 || bindingAll) return;
    setBindingAll(true);
    const keywords = urgentKeywords
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const item of unboundFiltered.slice(0, 25)) {
      await bindExternalScope({
        accountId: pickingAccount.id,
        scopeExternalId: item.externalId,
        scopeName: item.name,
        scopeType: item.scopeType,
        topicId: selectedTopicId === "all" ? null : selectedTopicId,
        urgentKeywords: keywords,
      });
    }
    setBindingAll(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            「{space.name}」数据源
          </span>
          {lastSyncedLabel && (
            <span className="text-[11px] text-muted-foreground/75 tabular-nums">
              上次同步：{lastSyncedLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {coreStatus === "connected" && canSync && (
            <Button
              variant="secondary"
              size="xs"
              disabled={syncing}
              className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
              onClick={() => void handleSyncNow()}
            >
              {syncing ? (
                <Spinner className="size-3" />
              ) : (
                <RefreshCwIcon className="size-3" />
              )}
              <span>立即同步</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="xs"
            className="h-[26px] rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => openAppSettings("accounts")}
          >
            管理已连账号
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[780px] flex-col gap-6">
          {/* Unified one-stop tool catalog */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  接入工具与文件夹
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  直接在这里连接常用工具。邮箱与 MCP 连上即自动开启；GitHub、Asana、WhatsApp 可按需挑选关注的仓库、项目或群聊。
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {/* Local workspace folder card */}
              <div className="flex flex-col justify-between gap-3 rounded-xl bg-surface p-3.5">
                <div className="flex items-start gap-2.5">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-foreground ring-1 ring-border">
                    <ChannelGlyph icon="folder" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-foreground">
                      本地文件夹
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                      让工程师在安全沙箱里查看或修改代码
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowManualPath((v) => !v)}
                    className="inline-flex items-center gap-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {showManualPath ? (
                      <ChevronDownIcon className="size-3" />
                    ) : (
                      <ChevronRightIcon className="size-3" />
                    )}
                    <span>粘贴路径</span>
                  </button>
                  {Boolean(window.lila?.pickDirectory) ? (
                    <Button
                      size="xs"
                      disabled={binding}
                      className="h-7 gap-1 rounded-lg px-2.5 text-xs"
                      onClick={() => void handlePickDirectory()}
                    >
                      <FolderPlusIcon className="size-3" />
                      <span>选择文件夹</span>
                    </Button>
                  ) : (
                    <Button
                      size="xs"
                      variant="secondary"
                      className="h-7 rounded-lg px-2.5 text-xs"
                      onClick={() => setShowManualPath(true)}
                    >
                      添加路径
                    </Button>
                  )}
                </div>
              </div>

              {/* Built-in external connectors */}
              {TOOL_CATALOG.map((tool) => {
                const accounts = connectedAccounts.filter(
                  (a) => a.connectorId === tool.id,
                );
                const primaryAcc = accounts[0] ?? null;
                const boundCount = space.scopes.filter(
                  (s) =>
                    s.enabled &&
                    (s.connectorId === tool.id ||
                      (tool.id === "email" && s.icon === "mail") ||
                      (tool.id === "github" && s.icon === "github") ||
                      (tool.id === "asana" && s.icon === "asana") ||
                      (tool.id === "whatsapp" && s.icon === "whatsapp")),
                ).length;

                return (
                  <div
                    key={tool.id}
                    className="flex flex-col justify-between gap-3 rounded-xl bg-surface p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-foreground ring-1 ring-border">
                          <ChannelGlyph icon={tool.icon} />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-foreground">
                            {tool.name}
                          </div>
                          <div className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">
                            {primaryAcc ? primaryAcc.displayName : tool.hint}
                          </div>
                        </div>
                      </div>
                      {boundCount > 0 && (
                        <Badge
                          variant="secondary"
                          className="h-5 shrink-0 rounded-md bg-success/10 px-1.5 text-[10.5px] font-medium text-success-foreground tabular-nums"
                        >
                          已启用 {boundCount}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1.5">
                      {primaryAcc ? (
                        <>
                          <Button
                            size="xs"
                            variant="outline"
                            className="h-7 rounded-lg px-2.5 text-xs"
                            onClick={() => void openScopePicker(primaryAcc.id)}
                          >
                            {tool.autoReady ? "调整范围" : "选择关注项"}
                          </Button>
                          {tool.id !== "whatsapp" && (
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              title={`新增另一个 ${tool.name} 账号`}
                              aria-label={`新增另一个 ${tool.name} 账号`}
                              className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                if (tool.id !== "whatsapp") {
                                  setAuthDialogConnector(tool.id);
                                }
                              }}
                            >
                              <PlusIcon className="size-3.5" />
                            </Button>
                          )}
                        </>
                      ) : (
                        <Button
                          size="xs"
                          variant="secondary"
                          className="h-7 rounded-lg px-2.5 text-xs"
                          onClick={() => {
                            if (tool.id === "whatsapp") {
                              setActiveDialog("qr");
                            } else {
                              setAuthDialogConnector(tool.id);
                            }
                          }}
                        >
                          {tool.id === "whatsapp" ? "扫码连接" : "连接"}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {showManualPath && (
              <div className="flex items-center gap-2 rounded-xl bg-surface p-3 ring-1 ring-border">
                <Input
                  autoFocus
                  value={manualPath}
                  onChange={(e) => setManualPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleBindManual();
                    }
                  }}
                  aria-label="文件夹路径"
                  placeholder="粘贴或输入本地文件夹路径，例如 /Users/you/projects/app"
                  className="h-8 flex-1 rounded-lg bg-background font-mono text-xs"
                />
                <Button
                  size="sm"
                  disabled={binding || !manualPath.trim()}
                  className="h-8 shrink-0 rounded-lg px-3 text-xs"
                  onClick={() => void handleBindManual()}
                >
                  添加
                </Button>
              </div>
            )}
          </section>

          {/* Inline scope picker drawer/panel for selected connected account */}
          {pickingAccount && (
            <section className="flex flex-col gap-3 rounded-xl bg-surface p-4 ring-1 ring-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    选择「{pickingAccount.displayName}」中要关注的资源
                  </span>
                  {connectedAccounts.filter(
                    (a) => a.connectorId === pickingAccount.connectorId,
                  ).length > 1 && (
                    <NativeSelect
                      size="sm"
                      aria-label="切换账号"
                      value={pickingAccount.id}
                      onChange={(e) => void openScopePicker(e.target.value)}
                      className="w-[160px] bg-background text-xs"
                    >
                      {connectedAccounts
                        .filter(
                          (a) => a.connectorId === pickingAccount.connectorId,
                        )
                        .map((acc) => (
                          <NativeSelectOption key={acc.id} value={acc.id}>
                            {acc.displayName}
                          </NativeSelectOption>
                        ))}
                    </NativeSelect>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {unboundFiltered.length > 1 && (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={bindingAll}
                      className="h-6 rounded-md px-2 text-[11px]"
                      onClick={() => void handleBindAllFiltered()}
                    >
                      {bindingAll
                        ? "启用中…"
                        : `一键全部启用 (${Math.min(unboundFiltered.length, 25)})`}
                    </Button>
                  )}
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="关闭资源选择面板"
                    className="size-6 rounded-md text-muted-foreground hover:text-foreground"
                    onClick={() => setPickingAccountId(null)}
                  >
                    <XIcon className="size-3.5" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={remoteFilter}
                    onChange={(e) => setRemoteFilter(e.target.value)}
                    placeholder="搜索仓库、项目、文件夹或联系人…"
                    className="h-7 rounded-lg bg-background pl-8 text-xs"
                  />
                </div>
                {space.topics.length > 2 && (
                  <NativeSelect
                    size="sm"
                    aria-label="归属主题"
                    value={selectedTopicId}
                    onChange={(e) => setSelectedTopicId(e.target.value)}
                    className="w-[120px] bg-background text-xs"
                  >
                    <NativeSelectOption value="all">归属：通用</NativeSelectOption>
                    {space.topics
                      .filter((t) => t.id !== "all")
                      .map((t) => (
                        <NativeSelectOption key={t.id} value={t.id}>
                          {t.name}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                )}
                <Input
                  value={urgentKeywords}
                  onChange={(e) => setUrgentKeywords(e.target.value)}
                  aria-label="重要提醒关键词（可选）"
                  placeholder="重要提醒词（可选，逗号分隔）"
                  className="h-7 w-[190px] rounded-lg bg-background text-xs"
                />
              </div>

              {loadingRemote ? (
                <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                  <Spinner className="size-3.5" />
                  <span role="status">正在读取可用列表…</span>
                </div>
              ) : remoteError ? (
                <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                  <span role="status">暂时无法读取列表，请稍后重试。</span>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => void openScopePicker(pickingAccount.id)}
                  >
                    重试
                  </Button>
                </div>
              ) : filteredRemoteScopes.length === 0 ? (
                <div className="py-2 text-xs text-muted-foreground">
                  {remoteScopes.length === 0
                    ? "该账号下暂未发现可勾选的资源。"
                    : "没有匹配搜索词的资源。"}
                </div>
              ) : (
                <div className="flex max-h-[240px] flex-col gap-1.5 overflow-y-auto pr-1">
                  {filteredRemoteScopes.map((item) => {
                    const alreadyBound = boundExternalIds.has(item.externalId);
                    return (
                      <div
                        key={item.externalId}
                        className="flex items-center justify-between gap-2 rounded-lg bg-background px-3 py-2 ring-1 ring-border"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-foreground">
                            {item.name}
                          </div>
                          <div className="truncate font-mono text-[11px] text-muted-foreground">
                            {item.externalId}
                          </div>
                        </div>
                        <Button
                          size="xs"
                          variant={alreadyBound ? "secondary" : "default"}
                          disabled={alreadyBound}
                          className="h-6 shrink-0 gap-1 rounded-md px-2.5 text-[11px]"
                          onClick={() =>
                            void bindExternalScope({
                              accountId: pickingAccount.id,
                              scopeExternalId: item.externalId,
                              scopeName: item.name,
                              scopeType: item.scopeType,
                              topicId:
                                selectedTopicId === "all"
                                  ? null
                                  : selectedTopicId,
                              urgentKeywords: urgentKeywords
                                .split(/[,，]/)
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                        >
                          {alreadyBound && <CheckIcon className="size-3" />}
                          <span>{alreadyBound ? "已启用" : "启用"}</span>
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Bound scopes list */}
          <section className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                当前空间已启用（{space.scopes.length}）
              </h2>
            </div>

            {space.scopes.length === 0 ? (
              <div className="rounded-xl bg-surface/60 py-8 text-center text-xs text-muted-foreground">
                还没有启用任何工具或文件夹。点击上方卡片即可一键接入。
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {space.scopes.map((sc) => {
                  const topicLabel =
                    sc.topicId && sc.topicId !== "all"
                      ? topicNameById.get(sc.topicId)
                      : null;
                  const isEditing = editingScopeId === sc.id;
                  const isLocal = sc.icon === "folder";

                  return (
                    <div
                      key={sc.id}
                      className="flex flex-col gap-2.5 rounded-xl bg-surface px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-3.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-md bg-background text-foreground ring-1 ring-border">
                            <ChannelGlyph icon={sc.icon} />
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13.5px] font-medium text-foreground">
                                {sc.name}
                              </span>
                              {topicLabel && (
                                <Badge
                                  variant="secondary"
                                  className="h-5 rounded-md bg-background px-1.5 text-[10.5px] font-medium text-muted-foreground ring-1 ring-border"
                                >
                                  {topicLabel}
                                </Badge>
                              )}
                              {sc.urgentKeywords && sc.urgentKeywords.length > 0 && (
                                <Badge
                                  variant="secondary"
                                  className="h-5 rounded-md bg-warning/15 px-1.5 text-[10.5px] font-medium text-warning-foreground"
                                >
                                  重要提醒：{sc.urgentKeywords.join("、")}
                                </Badge>
                              )}
                            </div>
                            <div className="truncate font-mono text-xs text-muted-foreground">
                              {sc.detail}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`编辑 ${sc.name} 配置`}
                            title="编辑归属主题与重要提醒词"
                            className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                            onClick={() =>
                              isEditing ? setEditingScopeId(null) : startEditScope(sc)
                            }
                          >
                            <PencilIcon className="size-3.5" />
                          </Button>
                          <Switch
                            checked={sc.enabled}
                            onCheckedChange={() => toggleScope(sc.id)}
                            aria-label={`开关 ${sc.name}`}
                          />
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`移除 ${sc.name}`}
                            className="size-7 rounded-md text-muted-foreground hover:text-destructive-foreground"
                            onClick={() => setConfirmRemoveScope(sc)}
                          >
                            <Trash2Icon className="size-3.5" />
                          </Button>
                        </div>
                      </div>

                      {isEditing && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5 pl-[42px]">
                          {space.topics.length > 2 && (
                            <NativeSelect
                              size="sm"
                              aria-label="归属主题"
                              value={editTopicId}
                              onChange={(e) => setEditTopicId(e.target.value)}
                              className="w-[140px] bg-background text-xs"
                            >
                              <NativeSelectOption value="all">
                                归属：通用
                              </NativeSelectOption>
                              {space.topics
                                .filter((t) => t.id !== "all")
                                .map((t) => (
                                  <NativeSelectOption key={t.id} value={t.id}>
                                    {t.name}
                                  </NativeSelectOption>
                                ))}
                            </NativeSelect>
                          )}
                          {!isLocal && (
                            <Input
                              value={editKeywords}
                              onChange={(e) => setEditKeywords(e.target.value)}
                              placeholder="重要提醒关键词（逗号分隔，命中时立刻通知）"
                              className="h-7 min-w-[200px] flex-1 rounded-lg bg-background text-xs"
                            />
                          )}
                          <div className="ml-auto flex items-center gap-1.5">
                            <Button
                              size="xs"
                              variant="ghost"
                              className="h-7 rounded-lg px-2 text-xs"
                              onClick={() => setEditingScopeId(null)}
                            >
                              取消
                            </Button>
                            <Button
                              size="xs"
                              disabled={savingEdit}
                              className="h-7 rounded-lg px-2.5 text-xs"
                              onClick={() => void commitEditScope(sc.id)}
                            >
                              {savingEdit ? "保存中…" : "保存"}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* In-place connector auth dialog (zero page hopping) */}
      <ConnectorAuthDialog
        connectorId={authDialogConnector}
        onClose={() => setAuthDialogConnector(null)}
        onConnected={handleAccountConnected}
      />

      <ConfirmDialog
        open={confirmRemoveScope !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmRemoveScope(null);
        }}
        title="移除此数据源？"
        description={
          confirmRemoveScope
            ? `将从「${space.name}」移除「${confirmRemoveScope.name}」。已同步的历史消息会保留，后续将不再更新。`
            : ""
        }
        confirmLabel="确认移除"
        onConfirm={() => {
          if (confirmRemoveScope) removeScope(confirmRemoveScope.id);
        }}
      />
    </div>
  );
}
