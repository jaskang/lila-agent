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

type SourceId = "local" | "email" | "github" | "asana" | "whatsapp" | "mcp-bridge";

interface SourceCatalogItem {
  id: SourceId;
  name: string;
  icon: ChannelIcon;
  shortHint: string;
  description: string;
  autoReady: boolean;
}

const SOURCE_CATALOG: SourceCatalogItem[] = [
  {
    id: "local",
    name: "本地文件夹",
    icon: "folder",
    shortHint: "代码目录与沙箱",
    description: "绑定本机代码或文档目录，让工程师在安全沙箱里排查、修改与运行测试。",
    autoReady: true,
  },
  {
    id: "email",
    name: "Email 邮箱",
    icon: "mail",
    shortHint: "自动同步收件箱",
    description: "连上即用，自动同步收件箱并支持按主题归类与关键词紧急提醒。",
    autoReady: true,
  },
  {
    id: "github",
    name: "GitHub",
    icon: "github",
    shortHint: "仓库 PR 与 Issue",
    description: "按空间挑选要关注的 GitHub 仓库，静默汇总 PR、Issue 与评审动态。",
    autoReady: false,
  },
  {
    id: "asana",
    name: "Asana",
    icon: "asana",
    shortHint: "项目任务与进度",
    description: "挑选当前空间负责的 Asana 项目，自动追踪任务变更与到期风险。",
    autoReady: false,
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    icon: "whatsapp",
    shortHint: "指定群聊与联系人",
    description: "保持在线同步，仅关注你主动勾选的客户群聊或联系人，绝不打扰无关消息。",
    autoReady: false,
  },
  {
    id: "mcp-bridge",
    name: "MCP 外部工具",
    icon: "plug",
    shortHint: "扩展第三方服务",
    description: "接入官方远程或本机扩展工具，连上即可自动启用，写操作均需你确认。",
    autoReady: true,
  },
];

function stripAccountPrefix(displayName: string): string {
  const sep = displayName.indexOf(" · ");
  if (sep > 0 && sep + 3 < displayName.length) {
    return displayName.slice(sep + 3).trim();
  }
  return displayName;
}

function scopeMatchesSource(scope: SpaceScope, sourceId: SourceId): boolean {
  switch (sourceId) {
    case "local":
      return (
        scope.connectorId === "local-workspace" ||
        scope.connectorId === "local" ||
        scope.icon === "folder"
      );
    case "email":
      return scope.connectorId === "email" || scope.icon === "mail";
    case "github":
      return scope.connectorId === "github" || scope.icon === "github";
    case "asana":
      return scope.connectorId === "asana" || scope.icon === "asana";
    case "whatsapp":
      return scope.connectorId === "whatsapp" || scope.icon === "whatsapp";
    case "mcp-bridge":
      return scope.connectorId === "mcp-bridge" || scope.icon === "plug";
  }
}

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

  // Master-detail active source (defaults to local workspace folder)
  const [selectedSourceId, setSelectedSourceId] = useState<SourceId>("local");
  const [selectedAccountIdBySource, setSelectedAccountIdBySource] = useState<
    Partial<Record<SourceId, string>>
  >({});
  const [scopeSearch, setScopeSearch] = useState("");

  const [showManualPath, setShowManualPath] = useState(false);
  const [manualPath, setManualPath] = useState("");
  const [binding, setBinding] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [authDialogConnector, setAuthDialogConnector] =
    useState<AuthDialogConnectorId | null>(null);

  // Inline scope picker for the active connected account
  const [pickingAccountId, setPickingAccountId] = useState<string | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const [remoteScopes, setRemoteScopes] = useState<ScopeDescriptor[]>([]);
  const [remoteFilter, setRemoteFilter] = useState("");
  const [selectedRemoteIds, setSelectedRemoteIds] = useState<Set<string>>(new Set());
  const [showPickerAdvanced, setShowPickerAdvanced] = useState(false);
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

  const activeSource =
    SOURCE_CATALOG.find((s) => s.id === selectedSourceId) ?? SOURCE_CATALOG[0]!;
  const isLocalSource = activeSource.id === "local";

  const activeSourceAccounts = isLocalSource
    ? []
    : connectedAccounts.filter((acc) => acc.connectorId === activeSource.id);
  const activeAccount =
    activeSourceAccounts.find(
      (acc) => acc.id === selectedAccountIdBySource[activeSource.id],
    ) ??
    activeSourceAccounts[0] ??
    null;

  const pickingAccount =
    pickingAccountId &&
    activeSourceAccounts.some((acc) => acc.id === pickingAccountId)
      ? activeSourceAccounts.find((acc) => acc.id === pickingAccountId) ?? null
      : null;

  const activeSourceScopes = space.scopes.filter((sc) =>
    scopeMatchesSource(sc, activeSource.id),
  );
  const activeEnabledCount = activeSourceScopes.filter((s) => s.enabled).length;

  const filteredActiveScopes = scopeSearch.trim()
    ? activeSourceScopes.filter((sc) => {
        const q = scopeSearch.trim().toLowerCase();
        return (
          sc.name.toLowerCase().includes(q) ||
          sc.detail.toLowerCase().includes(q)
        );
      })
    : activeSourceScopes;

  const canSync = space.scopes.some(
    (scope) =>
      scope.enabled &&
      (scope.icon === "github" || scope.icon === "asana" || scope.icon === "mail"),
  );

  const handleSelectSource = (sourceId: SourceId) => {
    if (sourceId === selectedSourceId) return;
    setSelectedSourceId(sourceId);
    setPickingAccountId(null);
    setEditingScopeId(null);
    setShowManualPath(false);
    setScopeSearch("");
  };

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

  const openScopePicker = async (accountId: string, autoPreselect = false) => {
    const request = ++scopeRequest.current;
    setPickingAccountId(accountId);
    setRemoteScopes([]);
    setSelectedRemoteIds(new Set());
    setShowPickerAdvanced(false);
    setRemoteFilter("");
    setRemoteError(false);
    setLoadingRemote(true);
    try {
      const list = await listConnectorAccountScopes(accountId);
      if (scopeRequest.current === request) {
        setRemoteScopes(list);
        if (autoPreselect) {
          const existing = new Set(
            space.scopes
              .filter((s) => s.accountId === accountId)
              .map((s) => s.detail),
          );
          const suggested = list
            .filter((item) => !existing.has(item.externalId))
            .slice(0, 3)
            .map((item) => item.externalId);
          setSelectedRemoteIds(new Set(suggested));
        }
      }
    } catch {
      if (scopeRequest.current === request) setRemoteError(true);
    } finally {
      if (scopeRequest.current === request) setLoadingRemote(false);
    }
  };

  const handleAccountConnected = (account: ConnectorAccountView) => {
    const sourceId = account.connectorId as SourceId;
    if (SOURCE_CATALOG.some((s) => s.id === sourceId)) {
      setSelectedSourceId(sourceId);
      setSelectedAccountIdBySource((prev) => ({
        ...prev,
        [sourceId]: account.id,
      }));
    }
    // Email & MCP auto-bind defaults; for selective connectors, open picker with smart preselection
    if (
      account.connectorId === "github" ||
      account.connectorId === "asana" ||
      account.connectorId === "whatsapp"
    ) {
      void openScopePicker(account.id, true);
    }
  };

  const handleConnectActiveSource = () => {
    if (activeSource.id === "local") return;
    if (activeSource.id === "whatsapp") {
      setActiveDialog("qr");
    } else {
      setAuthDialogConnector(activeSource.id);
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

  const toggleRemoteSelection = (externalId: string) => {
    setSelectedRemoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(externalId)) {
        next.delete(externalId);
      } else {
        next.add(externalId);
      }
      return next;
    });
  };

  const handleConfirmSelectedScopes = async () => {
    if (!pickingAccount || bindingAll) return;
    const toBind = remoteScopes.filter(
      (item) =>
        selectedRemoteIds.has(item.externalId) &&
        !boundExternalIds.has(item.externalId),
    );
    if (toBind.length === 0) {
      setPickingAccountId(null);
      return;
    }
    setBindingAll(true);
    const keywords = urgentKeywords
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const item of toBind) {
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
    setSelectedRemoteIds(new Set());
    setPickingAccountId(null);
    if (
      pickingAccount.connectorId === "github" ||
      pickingAccount.connectorId === "asana" ||
      pickingAccount.connectorId === "email"
    ) {
      void syncActiveSpaceNow();
    }
  };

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
    setPickingAccountId(null);
    if (
      pickingAccount.connectorId === "github" ||
      pickingAccount.connectorId === "asana" ||
      pickingAccount.connectorId === "email"
    ) {
      void syncActiveSpaceNow();
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-base font-semibold tracking-tight">
            连接
          </span>
          {lastSyncedLabel && (
            <span className="text-xs text-muted-foreground/75 tabular-nums">
              上次同步：{lastSyncedLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {coreStatus === "connected" && canSync && (
            <Button
              variant="secondary"
              size="sm"
              disabled={syncing}
              className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
              onClick={() => void handleSyncNow()}
            >
              {syncing ? (
                <Spinner className="size-3.5" />
              ) : (
                <RefreshCwIcon className="size-3.5" />
              )}
              <span>立即同步</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => openAppSettings("accounts")}
          >
            全局账号
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[780px] flex-col gap-6">
          {/* Top Source Selector Cards (clean overview, actions consolidated below) */}
          <section className="flex flex-col gap-3">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                外部工具与本地目录
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                选择要让 Lila 看到的工具或目录，授权后勾选需要关注的项目即可自动同步。
              </p>
            </div>

            <div
              role="tablist"
              aria-label="选择数据源"
              className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
            >
              {SOURCE_CATALOG.map((source) => {
                const selected = selectedSourceId === source.id;
                const accounts =
                  source.id === "local"
                    ? []
                    : connectedAccounts.filter((a) => a.connectorId === source.id);
                const sourceScopes = space.scopes.filter((s) =>
                  scopeMatchesSource(s, source.id),
                );
                const enabledCount = sourceScopes.filter((s) => s.enabled).length;
                const primaryAcc = accounts[0] ?? null;

                const cleanAccName = primaryAcc
                  ? stripAccountPrefix(primaryAcc.displayName)
                  : "";
                const subtitle =
                  source.id === "local"
                    ? sourceScopes.length > 0
                      ? `已绑定 ${sourceScopes.length} 个目录`
                      : source.shortHint
                    : primaryAcc
                      ? accounts.length > 1
                        ? `${cleanAccName} 等 ${accounts.length} 个`
                        : cleanAccName
                      : source.shortHint;

                return (
                  <button
                    key={source.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => handleSelectSource(source.id)}
                    className={cn(
                      "group/card flex flex-col gap-2 rounded-xl p-3 text-left transition-all duration-150 active:scale-[0.99]",
                      selected
                        ? "bg-info/8 shadow-2xs ring-1 ring-info/45"
                        : "bg-surface/80 ring-1 ring-border/70 hover:bg-surface hover:ring-foreground/20",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors",
                            selected
                              ? "bg-info/15 text-info-foreground"
                              : "bg-background text-muted-foreground ring-1 ring-border group-hover/card:text-foreground",
                          )}
                        >
                          <ChannelGlyph icon={source.icon} />
                        </span>
                        <span className="truncate text-sm font-semibold text-foreground">
                          {source.name}
                        </span>
                      </div>

                      {enabledCount > 0 ? (
                        <Badge
                          variant="secondary"
                          className="h-5 shrink-0 rounded-md bg-success/10 px-1.5 text-xs font-medium text-success-foreground tabular-nums"
                        >
                          已启用 {enabledCount}
                        </Badge>
                      ) : primaryAcc ? (
                        <Badge
                          variant="secondary"
                          className="h-5 shrink-0 rounded-md bg-background px-1.5 text-xs font-medium text-muted-foreground ring-1 ring-border"
                        >
                          已连接
                        </Badge>
                      ) : null}
                    </div>

                    <div
                      className={cn(
                        "truncate text-xs",
                        selected ? "text-foreground/75" : "text-muted-foreground",
                      )}
                    >
                      {subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Bottom Detail Panel for Selected Source */}
          <section
            role="tabpanel"
            aria-label={`${activeSource.name} 配置与启用项`}
            className="flex flex-col gap-4 border-t border-border pt-5"
          >
            {/* Detail Header + Consolidated Source Actions */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-foreground ring-1 ring-border">
                  <ChannelGlyph icon={activeSource.icon} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold tracking-tight text-foreground">
                      {activeSource.name}
                    </h3>
                    {activeSourceScopes.length > 0 && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        已启用 {activeEnabledCount} / {activeSourceScopes.length}
                      </span>
                    )}
                    {!isLocalSource && activeSourceAccounts.length === 1 && activeAccount && (
                      <Badge
                        variant="secondary"
                        className="h-5 rounded-md bg-surface px-2 text-xs font-normal text-muted-foreground ring-1 ring-border"
                      >
                        {activeAccount.displayName}
                      </Badge>
                    )}
                    {!isLocalSource && activeSourceAccounts.length > 1 && activeAccount && (
                      <NativeSelect
                        size="sm"
                        aria-label="切换账号"
                        value={activeAccount.id}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedAccountIdBySource((prev) => ({
                            ...prev,
                            [activeSource.id]: nextId,
                          }));
                          if (pickingAccountId) {
                            void openScopePicker(nextId);
                          }
                        }}
                        className="h-6 w-[164px] bg-background text-xs"
                      >
                        {activeSourceAccounts.map((acc) => (
                          <NativeSelectOption key={acc.id} value={acc.id}>
                            {acc.displayName}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {activeSource.description}
                  </p>
                </div>
              </div>

              {/* Action buttons for the active source */}
              <div className="flex shrink-0 items-center gap-1.5">
                {isLocalSource ? (
                  <>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                      onClick={() => setShowManualPath((v) => !v)}
                    >
                      {showManualPath ? (
                        <ChevronDownIcon className="size-3" />
                      ) : (
                        <ChevronRightIcon className="size-3" />
                      )}
                      <span>粘贴路径</span>
                    </Button>
                    {Boolean(window.lila?.pickDirectory) ? (
                      <Button
                        size="xs"
                        disabled={binding}
                        className="h-7 gap-1 rounded-lg px-2.5 text-xs"
                        onClick={() => void handlePickDirectory()}
                      >
                        <FolderPlusIcon className="size-3.5" />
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
                  </>
                ) : activeAccount ? (
                  <>
                    {activeSource.id === "whatsapp" ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={handleConnectActiveSource}
                      >
                        扫码重连
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={handleConnectActiveSource}
                      >
                        <PlusIcon className="size-3" />
                        <span>新增账号</span>
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant={pickingAccount ? "secondary" : "default"}
                      className="h-7 rounded-lg px-2.5 text-xs"
                      onClick={() => {
                        if (pickingAccount) {
                          setPickingAccountId(null);
                        } else {
                          void openScopePicker(activeAccount.id);
                        }
                      }}
                    >
                      {pickingAccount
                        ? "收起选择列表"
                        : activeSource.autoReady
                          ? "调整范围"
                          : "选择关注项"}
                    </Button>
                  </>
                ) : (
                  <Button
                    size="xs"
                    className="h-7 rounded-lg px-3 text-xs"
                    onClick={handleConnectActiveSource}
                  >
                    {activeSource.id === "whatsapp"
                      ? "扫码连接 WhatsApp"
                      : `连接 ${activeSource.name}`}
                  </Button>
                )}
              </div>
            </div>

            {/* Manual local path input bar */}
            {isLocalSource && showManualPath && (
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

            {/* Inline scope picker wizard for the active external account */}
            {pickingAccount && (
              <div className="flex flex-col gap-3 rounded-xl bg-surface p-4 ring-1 ring-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-semibold text-foreground">
                      勾选要关注的内容（{pickingAccount.displayName}）
                    </span>
                    <span className="text-xs text-muted-foreground">
                      已为你智能预选最近活跃项，确认后将立即首次同步。
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {unboundFiltered.length > 1 && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={bindingAll}
                        className="h-7 rounded-md px-2.5 text-xs"
                        onClick={() => void handleBindAllFiltered()}
                      >
                        {bindingAll
                          ? "启用中…"
                          : `全部关注 (${Math.min(unboundFiltered.length, 25)})`}
                      </Button>
                    )}
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="关闭选择面板"
                      className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                      onClick={() => setPickingAccountId(null)}
                    >
                      <XIcon className="size-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px] flex-1">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={remoteFilter}
                      onChange={(e) => setRemoteFilter(e.target.value)}
                      placeholder="搜索仓库、项目、文件夹或联系人…"
                      className="h-8 rounded-lg bg-background pl-8 text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1 px-2.5 text-xs text-muted-foreground"
                    onClick={() => setShowPickerAdvanced((v) => !v)}
                  >
                    {showPickerAdvanced ? (
                      <ChevronDownIcon className="size-3.5" />
                    ) : (
                      <ChevronRightIcon className="size-3.5" />
                    )}
                    <span>主题与提醒词（可选）</span>
                  </Button>
                </div>

                {showPickerAdvanced && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-background/70 p-2.5 ring-1 ring-border">
                    {space.topics.length > 2 && (
                      <NativeSelect
                        size="sm"
                        aria-label="归属主题"
                        value={selectedTopicId}
                        onChange={(e) => setSelectedTopicId(e.target.value)}
                        className="w-[140px] bg-background text-xs"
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
                      placeholder="重要提醒词（可选，逗号分隔，命中立刻通知）"
                      className="h-8 min-w-[220px] flex-1 rounded-lg bg-background text-xs"
                    />
                  </div>
                )}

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
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => void openScopePicker(pickingAccount.id)}
                    >
                      重试
                    </Button>
                  </div>
                ) : filteredRemoteScopes.length === 0 ? (
                  <div className="py-2 text-xs text-muted-foreground">
                    {remoteScopes.length === 0
                      ? "该账号下暂未发现可勾选的项目。"
                      : "没有匹配搜索词的项目。"}
                  </div>
                ) : (
                  <>
                    <div className="flex max-h-[240px] flex-col gap-1.5 overflow-y-auto pr-1">
                      {filteredRemoteScopes.map((item) => {
                        const alreadyBound = boundExternalIds.has(item.externalId);
                        const checked =
                          alreadyBound || selectedRemoteIds.has(item.externalId);
                        return (
                          <button
                            key={item.externalId}
                            type="button"
                            disabled={alreadyBound}
                            onClick={() => toggleRemoteSelection(item.externalId)}
                            className={cn(
                              "flex min-h-10 w-full items-center justify-between gap-2.5 rounded-lg bg-background px-3 py-2 text-left ring-1 transition-colors",
                              alreadyBound
                                ? "cursor-default opacity-65 ring-border"
                                : checked
                                  ? "ring-foreground/30"
                                  : "ring-border hover:bg-muted/40",
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={cn(
                                  "inline-flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                                  checked
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-input bg-background",
                                )}
                              >
                                {checked && <CheckIcon className="size-3" />}
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-foreground">
                                  {item.name}
                                </div>
                                <div className="truncate font-mono text-xs text-muted-foreground">
                                  {item.externalId}
                                </div>
                              </div>
                            </div>
                            {alreadyBound && (
                              <Badge
                                variant="secondary"
                                className="h-5 shrink-0 rounded-md px-1.5 text-xs"
                              >
                                已关注
                              </Badge>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
                      <span className="text-xs text-muted-foreground">
                        已勾选 {selectedRemoteIds.size} 项
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => setPickingAccountId(null)}
                        >
                          取消
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={bindingAll || selectedRemoteIds.size === 0}
                          className="h-8 px-3 text-xs"
                          onClick={() => void handleConfirmSelectedScopes()}
                        >
                          {bindingAll
                            ? "正在启用并同步…"
                            : `完成关注并同步 (${selectedRemoteIds.size})`}
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Bound scopes list for the active source only */}
            {activeSourceScopes.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 rounded-xl bg-surface/60 px-6 py-9 text-center">
                <div className="text-xs font-medium text-foreground">
                  {isLocalSource
                    ? "当前空间暂未绑定本地文件夹"
                    : activeAccount
                      ? `当前空间尚未启用任何 ${activeSource.name} 关注项`
                      : `尚未连接 ${activeSource.name} 账号`}
                </div>
                <p className="max-w-[420px] text-xs leading-relaxed text-muted-foreground">
                  {isLocalSource
                    ? "添加本地项目目录后，工程师即可在沙箱中排查代码、修改文件并运行测试。"
                    : activeAccount
                      ? "点击下方按钮挑选该账号下要同步进当前空间的资源范围。"
                      : activeSource.description}
                </p>
                <div className="pt-1">
                  {isLocalSource ? (
                    Boolean(window.lila?.pickDirectory) ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={binding}
                        className="h-7 gap-1.5 rounded-lg px-3 text-xs"
                        onClick={() => void handlePickDirectory()}
                      >
                        <FolderPlusIcon className="size-3.5" />
                        <span>选择本地文件夹</span>
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="outline"
                        className="h-7 rounded-lg px-3 text-xs"
                        onClick={() => setShowManualPath(true)}
                      >
                        粘贴文件夹路径
                      </Button>
                    )
                  ) : activeAccount ? (
                    !pickingAccount && (
                      <Button
                        size="xs"
                        variant="outline"
                        className="h-7 rounded-lg px-3 text-xs"
                        onClick={() => void openScopePicker(activeAccount.id)}
                      >
                        {activeSource.autoReady ? "查看并调整范围" : "选择要关注的资源"}
                      </Button>
                    )
                  ) : (
                    <Button
                      size="xs"
                      variant="outline"
                      className="h-7 rounded-lg px-3 text-xs"
                      onClick={handleConnectActiveSource}
                    >
                      {activeSource.id === "whatsapp"
                        ? "扫码连接 WhatsApp"
                        : `立即连接 ${activeSource.name}`}
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {activeSourceScopes.length >= 5 && (
                  <div className="relative">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={scopeSearch}
                      onChange={(e) => setScopeSearch(e.target.value)}
                      placeholder={`筛选已启用的 ${activeSource.name} 项目…`}
                      className="h-8 rounded-lg bg-surface pl-8 text-xs"
                    />
                  </div>
                )}

                {filteredActiveScopes.length === 0 ? (
                  <div className="rounded-xl bg-surface/60 py-6 text-center text-xs text-muted-foreground">
                    没有匹配「{scopeSearch.trim()}」的已启用项
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {filteredActiveScopes.map((sc) => {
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
                                  <span className="truncate text-sm font-medium text-foreground">
                                    {sc.name}
                                  </span>
                                  {topicLabel && (
                                    <Badge
                                      variant="secondary"
                                      className="h-5 rounded-md bg-background px-1.5 text-xs font-medium text-muted-foreground ring-1 ring-border"
                                    >
                                      {topicLabel}
                                    </Badge>
                                  )}
                                  {sc.urgentKeywords &&
                                    sc.urgentKeywords.length > 0 && (
                                      <Badge
                                        variant="secondary"
                                        className="h-5 rounded-md bg-warning/15 px-1.5 text-xs font-medium text-warning-foreground"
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
                                  isEditing
                                    ? setEditingScopeId(null)
                                    : startEditScope(sc)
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
              </div>
            )}
          </section>
        </div>
      </div>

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
        title="移除连接？"
        description={
          confirmRemoveScope
            ? `确定从「${space.name}」空间移除「${confirmRemoveScope.name}」吗？后续可随时重新添加。`
            : ""
        }
        confirmLabel="确认移除"
        onConfirm={() => {
          if (confirmRemoveScope) {
            void removeScope(confirmRemoveScope.id);
          }
        }}
      />
    </div>
  );
}
