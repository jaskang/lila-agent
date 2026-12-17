import type { ConnectorAccountView, ScopeDescriptor } from "@lila/protocol";
import {
  Building2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderPlusIcon,
  GitBranchIcon,
  LockIcon,
  MessageSquareIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
  UserIcon,
  UsersIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
}

const SOURCE_CATALOG: SourceCatalogItem[] = [
  {
    id: "local",
    name: "本地文件夹",
    icon: "folder",
    shortHint: "代码目录与沙箱",
    description: "绑定本机代码或文档目录，让工程师在安全沙箱里排查、修改与运行测试。",
  },
  {
    id: "email",
    name: "Email 邮箱",
    icon: "mail",
    shortHint: "按邮箱账号接入",
    description: "开启邮箱后自动同步收件箱与正常文件夹，自动排除垃圾邮件、草稿与回收站。",
  },
  {
    id: "github",
    name: "GitHub",
    icon: "github",
    shortHint: "按组织或仓库开关",
    description: "按组织或具体仓库直接开关，静默汇总 PR、Issue 与评审动态。",
  },
  {
    id: "asana",
    name: "Asana",
    icon: "asana",
    shortHint: "按工作区与项目开关",
    description: "直接开关当前空间关注的 Asana 项目，自动追踪任务变更与到期风险。",
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    icon: "whatsapp",
    shortHint: "关注全部或指定聊天",
    description: "选择要在动态、提醒和简报中关注的聊天。启用后可跨所有可见聊天查询。",
  },
  {
    id: "mcp-bridge",
    name: "MCP 外部工具",
    icon: "plug",
    shortHint: "按需开关扩展工具",
    description: "按空间开关要向助手开放的外部 MCP 工具，写操作均需你确认。",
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

interface GitHubOwnerGroup {
  key: string;
  owner: string;
  ownerType: "Organization" | "User";
  isSelfUser: boolean;
  ownerScope: ScopeDescriptor | null;
  repos: ScopeDescriptor[];
}

function getGitHubRepoShortName(item: ScopeDescriptor): string {
  const metaName =
    typeof item.meta?.repoName === "string" ? item.meta.repoName.trim() : "";
  if (metaName) return metaName;
  const slashIdx = item.externalId.indexOf("/");
  if (slashIdx > 0 && slashIdx + 1 < item.externalId.length) {
    return item.externalId.slice(slashIdx + 1);
  }
  return item.name;
}

function buildGitHubMergedGroups(
  remoteItems: ScopeDescriptor[],
  boundScopes: SpaceScope[],
): GitHubOwnerGroup[] {
  const merged = new Map<string, ScopeDescriptor>();
  for (const item of remoteItems) {
    merged.set(item.externalId, item);
  }
  // Ensure already-bound scopes (e.g. older repos beyond remote top-100) stay visible
  for (const sc of boundScopes) {
    if (merged.has(sc.detail)) continue;
    const detail = sc.detail.trim();
    if (sc.scopeType === "org" || detail.startsWith("org:")) {
      const owner = detail.replace(/^org:/, "").trim() || sc.name;
      merged.set(detail, {
        externalId: detail,
        name: owner,
        scopeType: "org",
        meta: { owner, ownerType: "Organization" },
      });
    } else if (sc.scopeType === "user" || detail.startsWith("user:")) {
      const owner = detail.replace(/^user:/, "").trim() || sc.name;
      merged.set(detail, {
        externalId: detail,
        name: owner,
        scopeType: "user",
        meta: { owner, ownerType: "User", isSelfUser: true },
      });
    } else {
      const slashIdx = detail.indexOf("/");
      const owner = slashIdx > 0 ? detail.slice(0, slashIdx) : sc.name;
      const repoName = slashIdx > 0 ? detail.slice(slashIdx + 1) : detail;
      merged.set(detail, {
        externalId: detail,
        name: sc.name,
        scopeType: "repo",
        meta: { owner, ownerType: "User", repoName },
      });
    }
  }

  const groups = new Map<string, GitHubOwnerGroup>();
  const ensureGroup = (
    owner: string,
    ownerType: "Organization" | "User",
    isSelfUser = false,
  ): GitHubOwnerGroup => {
    const key = owner.toLowerCase();
    const existing = groups.get(key);
    if (existing) {
      if (ownerType === "Organization") existing.ownerType = "Organization";
      if (isSelfUser) existing.isSelfUser = true;
      return existing;
    }
    const created: GitHubOwnerGroup = {
      key,
      owner,
      ownerType,
      isSelfUser,
      ownerScope: null,
      repos: [],
    };
    groups.set(key, created);
    return created;
  };

  for (const item of merged.values()) {
    if (
      item.scopeType === "org" ||
      item.scopeType === "user" ||
      item.externalId.startsWith("org:") ||
      item.externalId.startsWith("user:")
    ) {
      const isOrg =
        item.scopeType === "org" || item.externalId.startsWith("org:");
      const owner =
        (typeof item.meta?.owner === "string" && item.meta.owner.trim()) ||
        item.externalId.replace(/^(org|user):/, "").trim() ||
        item.name;
      const isSelfUser = Boolean(item.meta?.isSelfUser) || !isOrg;
      const group = ensureGroup(
        owner,
        isOrg ? "Organization" : "User",
        isSelfUser,
      );
      group.ownerScope = item;
      continue;
    }

    const slashIdx = item.externalId.indexOf("/");
    const owner =
      (typeof item.meta?.owner === "string" && item.meta.owner.trim()) ||
      (slashIdx > 0 ? item.externalId.slice(0, slashIdx) : item.name);
    const ownerType =
      item.meta?.ownerType === "Organization" ? "Organization" : "User";
    const group = ensureGroup(owner, ownerType);
    group.repos.push(item);
  }

  return [...groups.values()].sort((a, b) => {
    const rank = (g: GitHubOwnerGroup) => {
      if (g.ownerType === "Organization") return 0;
      if (g.isSelfUser) return 1;
      return 2;
    };
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return a.owner.localeCompare(b.owner);
  });
}

interface AsanaWorkspaceGroup {
  workspaceName: string;
  projects: Array<{
    descriptor: ScopeDescriptor;
    projectName: string;
  }>;
}

function buildAsanaMergedGroups(
  remoteItems: ScopeDescriptor[],
  boundScopes: SpaceScope[],
): AsanaWorkspaceGroup[] {
  const merged = new Map<string, ScopeDescriptor>();
  for (const item of remoteItems) {
    merged.set(item.externalId, item);
  }
  for (const sc of boundScopes) {
    if (merged.has(sc.detail)) continue;
    merged.set(sc.detail, {
      externalId: sc.detail,
      name: sc.name,
      scopeType: sc.scopeType ?? "project",
    });
  }

  const byWorkspace = new Map<string, AsanaWorkspaceGroup>();
  for (const item of merged.values()) {
    const metaWs =
      typeof item.meta?.workspaceName === "string"
        ? item.meta.workspaceName.trim()
        : "";
    const sepIdx = item.name.indexOf(" / ");
    const workspaceName =
      metaWs || (sepIdx > 0 ? item.name.slice(0, sepIdx).trim() : "默认工作区");
    const projectName =
      sepIdx > 0 && item.name.slice(0, sepIdx).trim() === workspaceName
        ? item.name.slice(sepIdx + 3).trim()
        : item.name;

    let group = byWorkspace.get(workspaceName);
    if (!group) {
      group = { workspaceName, projects: [] };
      byWorkspace.set(workspaceName, group);
    }
    group.projects.push({ descriptor: item, projectName });
  }

  return [...byWorkspace.values()];
}

function parseMcpToolLabel(item: ScopeDescriptor): {
  toolName: string;
  readOnly: boolean | null;
  description: string;
} {
  const readOnly =
    typeof item.meta?.readOnly === "boolean"
      ? item.meta.readOnly
      : item.name.includes("(只读)")
        ? true
        : item.name.includes("(需审批)")
          ? false
          : null;
  const toolName = item.externalId || item.name.replace(/\s*\((只读|需审批)\)$/, "");
  const description =
    typeof item.meta?.description === "string" ? item.meta.description.trim() : "";
  return { toolName, readOnly, description };
}

export function ScopesView() {
  const space = useActiveSpace();
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const remoteScopesCacheByAccount = useWorkspaceStore(
    (s) => s.remoteScopesCacheByAccount,
  );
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

  const target = useWorkspaceStore((s) => s.scopeTarget);
  const targetSource =
    target?.spaceId === space.id
      ? SOURCE_CATALOG.find((src) => src.id === target.connectorId)?.id
      : undefined;
  const [selectedSourceId, setSelectedSourceId] = useState<SourceId>(targetSource ?? "local");
  useEffect(() => {
    if (target) useWorkspaceStore.setState({ scopeTarget: undefined });
  }, [target]);
  const [selectedAccountIdBySource, setSelectedAccountIdBySource] = useState<
    Partial<Record<SourceId, string>>
  >(targetSource && target ? { [targetSource]: target.accountId } : {});

  // Local folder binding state
  const [showManualPath, setShowManualPath] = useState(false);
  const [manualPath, setManualPath] = useState("");
  const [binding, setBinding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [authDialogConnector, setAuthDialogConnector] =
    useState<AuthDialogConnectorId | null>(null);

  // Remote catalog loading state per active account
  const [loadingAccountId, setLoadingAccountId] = useState<string | null>(null);
  const [errorAccountId, setErrorAccountId] = useState<string | null>(null);
  const [busyToggleKeys, setBusyToggleKeys] = useState<Set<string>>(new Set());
  const loadSeqRef = useRef(0);

  // Filter & expand state for direct-control lists
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "enabled">("all");
  const [waTypeFilter, setWaTypeFilter] = useState<"all" | "group" | "chat">("all");
  const [expandedGitHubOwners, setExpandedGitHubOwners] = useState<Set<string>>(
    new Set(),
  );
  const [expandedWaAccounts, setExpandedWaAccounts] = useState<Set<string>>(
    () => new Set(targetSource === "whatsapp" && target?.accountId ? [target.accountId] : []),
  );

  // Inline scope metadata editor (topic + urgent keywords)
  const [editingScopeId, setEditingScopeId] = useState<string | null>(null);
  const [editTopicId, setEditTopicId] = useState("all");
  const [editKeywords, setEditKeywords] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmRemoveScope, setConfirmRemoveScope] = useState<SpaceScope | null>(null);
  const [showEnabledSummary, setShowEnabledSummary] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!space.lastSyncedAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [space.lastSyncedAt]);

  const lastSyncedLabel = formatRelativeTime(space.lastSyncedAt, nowMs);
  const topicNameById = useMemo(
    () => new Map(space.topics.map((t) => [t.id, t.name])),
    [space.topics],
  );
  const connectedAccounts = useMemo(
    () => connectorAccounts.filter((a) => a.authState === "connected"),
    [connectorAccounts],
  );

  const activeSource =
    SOURCE_CATALOG.find((s) => s.id === selectedSourceId) ?? SOURCE_CATALOG[0]!;
  const isLocalSource = activeSource.id === "local";
  const isAccountDirectSource =
    activeSource.id === "email" || activeSource.id === "whatsapp";

  const activeSourceAccounts = useMemo(
    () =>
      isLocalSource
        ? []
        : connectedAccounts
            .filter((acc) => acc.connectorId === activeSource.id)
            .sort(
              (a, b) =>
                Number(b.id === selectedAccountIdBySource[activeSource.id]) -
                Number(a.id === selectedAccountIdBySource[activeSource.id]),
            ),
    [activeSource.id, connectedAccounts, isLocalSource, selectedAccountIdBySource],
  );

  const activeAccount =
    activeSourceAccounts.find(
      (acc) => acc.id === selectedAccountIdBySource[activeSource.id],
    ) ??
    activeSourceAccounts[0] ??
    null;

  const activeSourceScopes = useMemo(
    () => space.scopes.filter((sc) => scopeMatchesSource(sc, activeSource.id)),
    [activeSource.id, space.scopes],
  );

  const activeAccountScopes = useMemo(() => {
    if (!activeAccount) return [];
    return activeSourceScopes.filter((sc) => sc.accountId === activeAccount.id);
  }, [activeAccount, activeSourceScopes]);

  const activeAccountScopeByDetail = useMemo(
    () => new Map(activeAccountScopes.map((sc) => [sc.detail, sc])),
    [activeAccountScopes],
  );

  const loadAccountCatalog = useCallback(
    async (accountId: string, force = false) => {
      if (coreStatus !== "connected") return;
      const seq = ++loadSeqRef.current;
      setLoadingAccountId(accountId);
      setErrorAccountId((prev) => (prev === accountId ? null : prev));
      try {
        await listConnectorAccountScopes(accountId, { force });
      } catch {
        if (loadSeqRef.current === seq) {
          setErrorAccountId(accountId);
        }
      } finally {
        if (loadSeqRef.current === seq) {
          setLoadingAccountId((prev) => (prev === accountId ? null : prev));
        }
      }
    },
    [coreStatus, listConnectorAccountScopes],
  );

  // Auto-load catalog for GitHub / Asana / MCP when switching source or account
  useEffect(() => {
    if (
      coreStatus !== "connected" ||
      !activeAccount ||
      isLocalSource ||
      isAccountDirectSource
    ) {
      return;
    }
    const cached = remoteScopesCacheByAccount[activeAccount.id];
    const isFresh = cached && Date.now() - cached.fetchedAt < 120_000;
    if (!isFresh) {
      void loadAccountCatalog(activeAccount.id, false);
    }
  }, [
    activeAccount,
    coreStatus,
    isAccountDirectSource,
    isLocalSource,
    loadAccountCatalog,
    remoteScopesCacheByAccount,
  ]);

  // Lazy-load WhatsApp chat list only when an account's per-chat section is expanded
  useEffect(() => {
    if (activeSource.id !== "whatsapp" || coreStatus !== "connected") return;
    for (const acc of activeSourceAccounts) {
      if (!expandedWaAccounts.has(acc.id)) continue;
      const cached = remoteScopesCacheByAccount[acc.id];
      if (!cached || Date.now() - cached.fetchedAt > 60_000) {
        void loadAccountCatalog(acc.id, false);
      }
    }
  }, [
    activeSource.id,
    activeSourceAccounts,
    coreStatus,
    expandedWaAccounts,
    loadAccountCatalog,
    remoteScopesCacheByAccount,
  ]);

  const canSync = space.scopes.some(
    (scope) =>
      scope.enabled &&
      (scope.icon === "github" ||
        scope.icon === "asana" ||
        scope.icon === "mail" ||
        scope.icon === "whatsapp"),
  );

  const handleSelectSource = (sourceId: SourceId) => {
    if (sourceId === selectedSourceId) return;
    setSelectedSourceId(sourceId);
    setEditingScopeId(null);
    setShowManualPath(false);
    setSearchQuery("");
    setFilterMode("all");
    setWaTypeFilter("all");
  };

  const handleConnectActiveSource = () => {
    if (activeSource.id === "local") return;
    if (activeSource.id === "whatsapp") {
      setActiveDialog("whatsapp");
    } else {
      setAuthDialogConnector(activeSource.id);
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
    if (
      account.connectorId === "github" ||
      account.connectorId === "asana" ||
      account.connectorId === "mcp-bridge"
    ) {
      void loadAccountCatalog(account.id, true);
    }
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

  const handleSyncNow = async () => {
    setSyncing(true);
    await syncActiveSpaceNow();
    setSyncing(false);
  };

  const withBusyKey = async (key: string, fn: () => Promise<void>) => {
    if (busyToggleKeys.has(key)) return;
    setBusyToggleKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    try {
      await fn();
    } finally {
      setBusyToggleKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleDirectScopeToggle = async (
    account: ConnectorAccountView,
    descriptor: ScopeDescriptor,
    nextEnabled: boolean,
    options?: {
      displayNameOverride?: string;
      supersedeScopes?: SpaceScope[];
      silent?: boolean;
    },
  ) => {
    const key = `${account.id}::${descriptor.externalId}`;
    await withBusyKey(key, async () => {
      const existing = space.scopes.find(
        (sc) => sc.accountId === account.id && sc.detail === descriptor.externalId,
      );

      if (nextEnabled) {
        let ok = true;
        if (existing) {
          if (!existing.enabled) {
            toggleScope(existing.id, { enabled: true, silent: options?.silent });
          }
        } else {
          ok = await bindExternalScope({
            accountId: account.id,
            scopeExternalId: descriptor.externalId,
            scopeName: options?.displayNameOverride ?? descriptor.name,
            scopeType: descriptor.scopeType,
            topicId: null,
            silent: options?.silent,
          });
        }
        if (ok && options?.supersedeScopes?.length) {
          for (const sub of options.supersedeScopes) {
            if (sub.enabled && sub.detail !== descriptor.externalId) {
              toggleScope(sub.id, { enabled: false, silent: true });
            }
          }
        }
        if (
          ok &&
          (account.connectorId === "github" ||
            account.connectorId === "asana" ||
            account.connectorId === "email" ||
            account.connectorId === "whatsapp")
        ) {
          void syncActiveSpaceNow({ silent: true });
        }
      } else if (existing && existing.enabled) {
        toggleScope(existing.id, { enabled: false, silent: options?.silent });
      }
    });
  };

  const handleEmailAccountToggle = async (
    account: ConnectorAccountView,
    nextEnabled: boolean,
  ) => {
    const accountScopes = activeSourceScopes.filter(
      (sc) => sc.accountId === account.id,
    );
    const wildcardScope = accountScopes.find(
      (sc) => sc.detail === "*" || sc.scopeType === "account",
    );

    if (nextEnabled) {
      await handleDirectScopeToggle(
        account,
        {
          externalId: "*",
          name: stripAccountPrefix(account.displayName),
          scopeType: "account",
        },
        true,
        {
          supersedeScopes: accountScopes.filter(
            (sc) => sc.id !== wildcardScope?.id,
          ),
        },
      );
    } else {
      await withBusyKey(`${account.id}::*`, async () => {
        const enabledScopes = accountScopes.filter((sc) => sc.enabled);
        enabledScopes.forEach((sc, idx) => {
          toggleScope(sc.id, { enabled: false, silent: idx > 0 });
        });
      });
    }
  };

  const handleWhatsAppWholeAccountToggle = async (
    account: ConnectorAccountView,
    nextEnabled: boolean,
  ) => {
    const accountScopes = activeSourceScopes.filter(
      (sc) => sc.accountId === account.id,
    );
    const wildcardScope = accountScopes.find(
      (sc) => sc.detail === "*" || sc.scopeType === "all",
    );

    if (nextEnabled) {
      await handleDirectScopeToggle(
        account,
        {
          externalId: "*",
          name: "全部会话",
          scopeType: "all",
        },
        true,
        {
          supersedeScopes: accountScopes.filter(
            (sc) => sc.id !== wildcardScope?.id,
          ),
        },
      );
      setExpandedWaAccounts((prev) => {
        if (!prev.has(account.id)) return prev;
        const next = new Set(prev);
        next.delete(account.id);
        return next;
      });
    } else if (wildcardScope && wildcardScope.enabled) {
      await withBusyKey(`${account.id}::*`, async () => {
        toggleScope(wildcardScope.id, { enabled: false });
      });
    }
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

  const renderScopeEditBar = (sc: SpaceScope, hideKeywords = false) => {
    if (editingScopeId !== sc.id) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5">
        {space.topics.length > 2 && (
          <NativeSelect
            size="sm"
            aria-label="归属主题"
            value={editTopicId}
            onChange={(e) => setEditTopicId(e.target.value)}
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
        {!hideKeywords && (
          <Input
            value={editKeywords}
            onChange={(e) => setEditKeywords(e.target.value)}
            placeholder="重要提醒关键词（逗号分隔，命中立刻通知）"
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
    );
  };

  const renderScopeMetaBadges = (sc?: SpaceScope) => {
    if (!sc || !sc.enabled) return null;
    const topicLabel =
      sc.topicId && sc.topicId !== "all" ? topicNameById.get(sc.topicId) : null;
    return (
      <>
        {topicLabel && (
          <Badge
            variant="secondary"
            className="h-5 rounded bg-background px-1.5 text-xs font-medium text-muted-foreground ring-1 ring-border"
          >
            {topicLabel}
          </Badge>
        )}
        {sc.urgentKeywords && sc.urgentKeywords.length > 0 && (
          <Badge
            variant="secondary"
            className="h-5 rounded bg-warning/15 px-1.5 text-xs font-medium text-warning-foreground"
          >
            提醒：{sc.urgentKeywords.join("、")}
          </Badge>
        )}
      </>
    );
  };

  // Precomputed merged catalogs for GitHub / Asana / MCP
  const activeRemoteScopes = activeAccount
    ? (remoteScopesCacheByAccount[activeAccount.id]?.scopes ?? [])
    : [];
  const isLoadingActiveCatalog =
    activeAccount !== null && loadingAccountId === activeAccount.id;
  const hasActiveCatalogError =
    activeAccount !== null && errorAccountId === activeAccount.id;

  const gitHubGroups = useMemo(
    () =>
      activeSource.id === "github" && activeAccount
        ? buildGitHubMergedGroups(activeRemoteScopes, activeAccountScopes)
        : [],
    [activeAccount, activeAccountScopes, activeRemoteScopes, activeSource.id],
  );

  const asanaGroups = useMemo(
    () =>
      activeSource.id === "asana" && activeAccount
        ? buildAsanaMergedGroups(activeRemoteScopes, activeAccountScopes)
        : [],
    [activeAccount, activeAccountScopes, activeRemoteScopes, activeSource.id],
  );

  const mcpTools = useMemo(() => {
    if (activeSource.id !== "mcp-bridge" || !activeAccount) return [];
    const merged = new Map<string, ScopeDescriptor>();
    for (const item of activeRemoteScopes) {
      merged.set(item.externalId, item);
    }
    for (const sc of activeAccountScopes) {
      if (merged.has(sc.detail)) continue;
      merged.set(sc.detail, {
        externalId: sc.detail,
        name: sc.name,
        scopeType: sc.scopeType ?? "mcp_tool",
      });
    }
    return [...merged.values()];
  }, [activeAccount, activeAccountScopes, activeRemoteScopes, activeSource.id]);

  const activeEnabledCount = activeSourceScopes.filter((s) => s.enabled).length;

  const handleMcpBatchToggle = async (enableAll: boolean) => {
    if (!activeAccount || mcpTools.length === 0) return;
    await withBusyKey(`${activeAccount.id}::mcp-batch`, async () => {
      for (const tool of mcpTools) {
        const existing = activeAccountScopeByDetail.get(tool.externalId);
        if (enableAll) {
          if (existing) {
            if (!existing.enabled) {
              toggleScope(existing.id, { enabled: true, silent: true });
            }
          } else {
            await bindExternalScope({
              accountId: activeAccount.id,
              scopeExternalId: tool.externalId,
              scopeName: tool.name,
              scopeType: tool.scopeType,
              topicId: null,
              silent: true,
            });
          }
        } else if (existing?.enabled) {
          toggleScope(existing.id, { enabled: false, silent: true });
        }
      }
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-base font-semibold tracking-tight">空间连接</span>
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
            管理全部账号
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[780px] flex-col gap-6">
          {/* Active Scopes Audit Summary */}
          {(() => {
            const allEnabled = space.scopes.filter((sc) => sc.enabled);
            if (allEnabled.length === 0) return null;
            const resolveSourceId = (sc: SpaceScope): SourceId => {
              for (const src of SOURCE_CATALOG) {
                if (scopeMatchesSource(sc, src.id)) return src.id;
              }
              return "local";
            };
            return (
              <section className="rounded-xl bg-surface px-4 py-3 ring-1 ring-border/70">
                <button
                  type="button"
                  onClick={() => setShowEnabledSummary((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left text-xs"
                >
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <span>当前空间已生效连接</span>
                    <Badge
                      variant="secondary"
                      className="h-5 rounded-md bg-success/10 px-1.5 text-xs font-medium text-success-foreground tabular-nums"
                    >
                      {allEnabled.length}
                    </Badge>
                  </span>
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <span>{showEnabledSummary ? "收起清单" : "展开盘点"}</span>
                    {showEnabledSummary ? (
                      <ChevronDownIcon className="size-3.5" />
                    ) : (
                      <ChevronRightIcon className="size-3.5" />
                    )}
                  </span>
                </button>
                {showEnabledSummary && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
                    {allEnabled.map((sc) => {
                      const sourceId = resolveSourceId(sc);
                      const topicName =
                        sc.topicId && sc.topicId !== "all"
                          ? topicNameById.get(sc.topicId)
                          : null;
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => handleSelectSource(sourceId)}
                          title={`${sc.name}${sc.detail ? ` (${sc.detail})` : ""} · 点击定位配置`}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-background px-2.5 py-1 text-xs text-foreground ring-1 ring-border transition-colors hover:bg-accent"
                        >
                          <ChannelGlyph icon={sc.icon} className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="max-w-[200px] truncate font-medium">{sc.name}</span>
                          {topicName && (
                            <span className="shrink-0 rounded bg-surface px-1 text-xs text-muted-foreground">
                              {topicName}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })()}

          {/* Top Source Selector Cards */}
          <section className="flex flex-col gap-3">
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
                const enabledScopes = sourceScopes.filter((s) => s.enabled);
                const enabledCount = enabledScopes.length;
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

                const hasWildcardEnabled = enabledScopes.some(
                  (sc) => sc.detail === "*" || sc.scopeType === "all" || sc.scopeType === "account",
                );

                const statusBadgeLabel =
                  enabledCount > 0
                    ? source.id === "whatsapp" && hasWildcardEnabled
                      ? "全部会话"
                      : source.id === "email" && enabledCount === 1
                        ? "已启用"
                        : `已启用 ${enabledCount}`
                    : null;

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

                      {statusBadgeLabel ? (
                        <Badge
                          variant="secondary"
                          className="h-5 shrink-0 rounded-md bg-success/10 px-1.5 text-xs font-medium text-success-foreground tabular-nums"
                        >
                          {statusBadgeLabel}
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

          {/* Bottom Direct-Control Panel */}
          <section
            role="tabpanel"
            aria-label={`${activeSource.name} 配置与开关`}
            className="flex flex-col gap-4 border-t border-border pt-5"
          >
            {/* Detail Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-foreground ring-1 ring-border">
                  <ChannelGlyph icon={activeSource.icon} />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold tracking-tight text-foreground">
                      {activeSource.name}
                    </h3>
                    {activeEnabledCount > 0 && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {activeSource.id === "whatsapp" &&
                        activeSourceScopes.some(
                          (s) => s.enabled && (s.detail === "*" || s.scopeType === "all"),
                        )
                          ? "已关注全部聊天"
                          : `已启用 ${activeEnabledCount}`}
                      </span>
                    )}
                    {!isLocalSource &&
                      !isAccountDirectSource &&
                      activeSourceAccounts.length === 1 &&
                      activeAccount && (
                        <Badge
                          variant="secondary"
                          className="h-5 rounded-md bg-surface px-2 text-xs font-normal text-muted-foreground ring-1 ring-border"
                        >
                          {stripAccountPrefix(activeAccount.displayName)}
                        </Badge>
                      )}
                    {!isLocalSource &&
                      !isAccountDirectSource &&
                      activeSourceAccounts.length > 1 &&
                      activeAccount && (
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
                          }}
                          className="h-6 w-[176px] bg-background text-xs"
                        >
                          {activeSourceAccounts.map((acc) => (
                            <NativeSelectOption key={acc.id} value={acc.id}>
                              {stripAccountPrefix(acc.displayName)}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      )}
                  </div>
                  {(isLocalSource
                    ? activeSourceScopes.length === 0
                    : activeSourceAccounts.length === 0) && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {activeSource.description}
                    </p>
                  )}
                </div>
              </div>

              {/* Action buttons */}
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
                    {window.lila?.pickDirectory ? (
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
                ) : activeSourceAccounts.length > 0 ? (
                  <>
                    {!isAccountDirectSource && activeAccount && (
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={isLoadingActiveCatalog}
                        aria-label="刷新可用列表"
                        title="刷新远端可用列表"
                        className="h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => void loadAccountCatalog(activeAccount.id, true)}
                      >
                        <RefreshCwIcon
                          className={cn(
                            "size-3",
                            isLoadingActiveCatalog && "animate-spin",
                          )}
                        />
                        <span>刷新列表</span>
                      </Button>
                    )}
                    {activeSource.id === "whatsapp" ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={handleConnectActiveSource}
                      >
                        检查连接
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={handleConnectActiveSource}
                      >
                        <PlusIcon className="size-3" />
                        <span>
                          {activeSource.id === "email"
                            ? "新增邮箱"
                            : activeSource.id === "mcp-bridge"
                              ? "添加 MCP"
                              : "新增账号"}
                        </span>
                      </Button>
                    )}
                  </>
                ) : null}
              </div>
            </div>

            {/* 1. Local Folders */}
            {isLocalSource && (
              <>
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

                {activeSourceScopes.length === 0 ? (
                  <div className="flex flex-col items-center gap-2.5 rounded-xl bg-surface/60 px-6 py-9 text-center">
                    <div className="text-xs font-medium text-foreground">
                      当前空间暂未绑定本地文件夹
                    </div>
                    <p className="max-w-[420px] text-xs leading-relaxed text-muted-foreground">
                      添加本地项目目录后，工程师即可在沙箱中排查代码、修改文件并运行测试。
                    </p>
                    <div className="pt-1">
                      {window.lila?.pickDirectory ? (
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
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {activeSourceScopes.map((sc) => {
                      const isEditing = editingScopeId === sc.id;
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
                                  {renderScopeMetaBadges(sc)}
                                </div>
                                <div className="truncate font-mono text-xs text-muted-foreground">
                                  {sc.detail}
                                </div>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {space.topics.length > 2 && (
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={`编辑 ${sc.name} 主题`}
                                  className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                  onClick={() =>
                                    isEditing
                                      ? setEditingScopeId(null)
                                      : startEditScope(sc)
                                  }
                                >
                                  <PencilIcon className="size-3.5" />
                                </Button>
                              )}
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
                          {renderScopeEditBar(sc, true)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {/* Empty unconnected state for external sources */}
            {!isLocalSource && activeSourceAccounts.length === 0 && (
              <div className="flex flex-col items-center gap-2.5 rounded-xl bg-surface/60 px-6 py-9 text-center">
                <div className="text-xs font-medium text-foreground">
                  尚未连接 {activeSource.name} 账号
                </div>
                <p className="max-w-[420px] text-xs leading-relaxed text-muted-foreground">
                  账号可以跨空间复用。请在连接后确认本空间使用的范围。
                </p>
                <div className="pt-1">
                  <Button
                    size="xs"
                    variant="outline"
                    className="h-7 rounded-lg px-3 text-xs"
                    onClick={handleConnectActiveSource}
                  >
                    {activeSource.id === "whatsapp"
                      ? "连接本机 WhatsApp"
                      : `立即连接 ${activeSource.name}`}
                  </Button>
                </div>
              </div>
            )}

            {/* 2. Email: Direct per-account toggle (all normal folders automatically) */}
            {activeSource.id === "email" && activeSourceAccounts.length > 0 && (
              <div className="flex flex-col gap-2">
                {activeSourceAccounts.map((account) => {
                  const accScopes = activeSourceScopes.filter(
                    (sc) => sc.accountId === account.id,
                  );
                  const activeEmailScope =
                    accScopes.find(
                      (sc) =>
                        sc.enabled &&
                        (sc.detail === "*" || sc.scopeType === "account"),
                    ) ?? accScopes.find((sc) => sc.enabled);
                  const isEnabled = Boolean(activeEmailScope);
                  const isBusy = busyToggleKeys.has(`${account.id}::*`);
                  const emailLabel = stripAccountPrefix(account.displayName);

                  return (
                    <div
                      key={account.id}
                      className="flex flex-col gap-2.5 rounded-xl bg-surface px-4 py-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-foreground ring-1 ring-border">
                            <ChannelGlyph icon="mail" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-foreground">
                                {emailLabel}
                              </span>
                              {renderScopeMetaBadges(activeEmailScope)}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              同步收件箱与正常文件夹（自动排除垃圾邮件、草稿与回收站）
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {activeEmailScope && (
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label={`编辑 ${emailLabel} 提醒词`}
                              title="编辑归属主题与重要提醒词"
                              className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                              onClick={() =>
                                editingScopeId === activeEmailScope.id
                                  ? setEditingScopeId(null)
                                  : startEditScope(activeEmailScope)
                              }
                            >
                              <PencilIcon className="size-3.5" />
                            </Button>
                          )}
                          <Switch
                            disabled={isBusy}
                            checked={isEnabled}
                            onCheckedChange={(checked) =>
                              void handleEmailAccountToggle(account, checked)
                            }
                            aria-label={`开关邮箱 ${emailLabel}`}
                          />
                        </div>
                      </div>
                      {activeEmailScope && renderScopeEditBar(activeEmailScope)}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 3. WhatsApp: Direct whole-account switch + optional collapsible per-chat fine control */}
            {activeSource.id === "whatsapp" && activeSourceAccounts.length > 0 && (
              <div className="flex flex-col gap-3">
                {activeSourceAccounts.map((account) => {
                  const accScopes = activeSourceScopes.filter(
                    (sc) => sc.accountId === account.id,
                  );
                  const wildcardScope = accScopes.find(
                    (sc) => sc.detail === "*" || sc.scopeType === "all",
                  );
                  const wholeEnabled = Boolean(wildcardScope?.enabled);
                  const specificScopes = accScopes.filter(
                    (sc) => sc.detail !== "*" && sc.scopeType !== "all",
                  );
                  const enabledSpecificCount = specificScopes.filter(
                    (sc) => sc.enabled,
                  ).length;
                  const accountLabel = stripAccountPrefix(account.displayName);
                  const isBusy = busyToggleKeys.has(`${account.id}::*`);
                  const showPerChat = expandedWaAccounts.has(account.id);

                  const waChatsRemote =
                    remoteScopesCacheByAccount[account.id]?.scopes ?? [];
                  const waChatByDetail = new Map(
                    specificScopes.map((sc) => [sc.detail, sc]),
                  );
                  const mergedWaChats: ScopeDescriptor[] = (() => {
                    const map = new Map<string, ScopeDescriptor>();
                    for (const item of waChatsRemote) {
                      map.set(item.externalId, item);
                    }
                    for (const sc of specificScopes) {
                      if (map.has(sc.detail)) continue;
                      map.set(sc.detail, {
                        externalId: sc.detail,
                        name: sc.name,
                        scopeType:
                          sc.scopeType ??
                          (sc.detail.endsWith("@g.us") ? "group" : "chat"),
                      });
                    }
                    return [...map.values()].sort((a, b) => {
                      const aOn = waChatByDetail.get(a.externalId)?.enabled ? 0 : 1;
                      const bOn = waChatByDetail.get(b.externalId)?.enabled ? 0 : 1;
                      if (aOn !== bOn) return aOn - bOn;
                      return a.name.localeCompare(b.name, "zh-CN");
                    });
                  })();

                  const filteredWaChats = mergedWaChats.filter((chat) => {
                    const isGroup =
                      chat.scopeType === "group" ||
                      chat.externalId.endsWith("@g.us");
                    if (waTypeFilter === "group" && !isGroup) return false;
                    if (waTypeFilter === "chat" && isGroup) return false;
                    if (
                      filterMode === "enabled" &&
                      !waChatByDetail.get(chat.externalId)?.enabled
                    ) {
                      return false;
                    }
                    const q = searchQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      chat.name.toLowerCase().includes(q) ||
                      chat.externalId.toLowerCase().includes(q)
                    );
                  });

                  const isLoadingChats = loadingAccountId === account.id;

                  return (
                    <div
                      key={account.id}
                      className="overflow-hidden rounded-xl bg-surface ring-1 ring-border/70"
                    >
                      {/* Main Whole-Account Row */}
                      <div className="flex flex-col gap-2.5 px-4 py-3.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-foreground ring-1 ring-border">
                              <ChannelGlyph icon="whatsapp" />
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-sm font-medium text-foreground">
                                  {accountLabel}
                                </span>
                                {wholeEnabled ? (
                                  <Badge
                                    variant="secondary"
                                    className="h-5 rounded-md bg-success/10 px-1.5 text-xs font-medium text-success-foreground"
                                  >
                                    全部会话
                                  </Badge>
                                ) : enabledSpecificCount > 0 ? (
                                  <Badge
                                    variant="secondary"
                                    className="h-5 rounded-md bg-info/10 px-1.5 text-xs font-medium text-info-foreground tabular-nums"
                                  >
                                    已选 {enabledSpecificCount} 个会话
                                  </Badge>
                                ) : null}
                                {wildcardScope &&
                                  renderScopeMetaBadges(wildcardScope)}
                              </div>
                              <div className="truncate text-xs text-muted-foreground">
                                关注所有可见聊天（包括新会话）。不限制主动查询范围。
                              </div>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {wholeEnabled && wildcardScope && (
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                aria-label="编辑 WhatsApp 提醒词"
                                title="编辑归属主题与重要提醒词"
                                className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                onClick={() =>
                                  editingScopeId === wildcardScope.id
                                    ? setEditingScopeId(null)
                                    : startEditScope(wildcardScope)
                                }
                              >
                                <PencilIcon className="size-3.5" />
                              </Button>
                            )}
                            <Switch
                              disabled={isBusy}
                              checked={wholeEnabled}
                              onCheckedChange={(checked) =>
                                void handleWhatsAppWholeAccountToggle(
                                  account,
                                  checked,
                                )
                              }
                              aria-label={`开关 WhatsApp 全部会话 ${accountLabel}`}
                            />
                          </div>
                        </div>
                        {wholeEnabled &&
                          wildcardScope &&
                          renderScopeEditBar(wildcardScope)}
                      </div>

                      {/* Collapsible Fine-Grained Chat Selector (only shown when whole-account is off) */}
                      {!wholeEnabled && (
                        <div className="border-t border-border/70">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedWaAccounts((prev) => {
                                const next = new Set(prev);
                                if (next.has(account.id)) {
                                  next.delete(account.id);
                                } else {
                                  next.add(account.id);
                                }
                                return next;
                              })
                            }
                            className="flex w-full items-center justify-between px-4 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-background/50 hover:text-foreground"
                          >
                            <span className="flex items-center gap-1.5">
                              {showPerChat ? (
                                <ChevronDownIcon className="size-3.5" />
                              ) : (
                                <ChevronRightIcon className="size-3.5" />
                              )}
                              <span>
                                仅关注指定群聊或联系人
                                {enabledSpecificCount > 0
                                  ? `（已开启 ${enabledSpecificCount} 个）`
                                  : "（可选）"}
                              </span>
                            </span>
                            <span className="text-xs">
                              {showPerChat ? "收起" : "展开"}
                            </span>
                          </button>

                          {showPerChat && (
                            <div className="flex flex-col gap-2.5 border-t border-border/60 bg-background/40 px-4 py-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="relative min-w-[180px] flex-1">
                                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                                  <Input
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="搜索群聊或联系人…"
                                    className="h-8 rounded-lg bg-background pl-8 text-xs"
                                  />
                                </div>
                                <div className="flex items-center gap-1 rounded-lg bg-surface p-0.5 ring-1 ring-border">
                                  {(
                                    [
                                      ["all", "全部"],
                                      ["group", "群聊"],
                                      ["chat", "私聊"],
                                    ] as const
                                  ).map(([key, label]) => (
                                    <button
                                      key={key}
                                      type="button"
                                      onClick={() => setWaTypeFilter(key)}
                                      className={cn(
                                        "rounded-md px-2 py-1 text-xs transition-colors",
                                        waTypeFilter === key
                                          ? "bg-background font-medium text-foreground shadow-2xs"
                                          : "text-muted-foreground hover:text-foreground",
                                      )}
                                    >
                                      {label}
                                    </button>
                                  ))}
                                </div>
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  disabled={isLoadingChats}
                                  className="h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground"
                                  onClick={() =>
                                    void loadAccountCatalog(account.id, true)
                                  }
                                >
                                  <RefreshCwIcon
                                    className={cn(
                                      "size-3",
                                      isLoadingChats && "animate-spin",
                                    )}
                                  />
                                  <span>刷新</span>
                                </Button>
                              </div>

                              {isLoadingChats && mergedWaChats.length === 0 ? (
                                <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                                  <Spinner className="size-3.5" />
                                  <span>正在读取会话列表…</span>
                                </div>
                              ) : filteredWaChats.length === 0 ? (
                                <div className="py-4 text-center text-xs text-muted-foreground">
                                  {mergedWaChats.length === 0
                                    ? "暂未同步到会话列表，可点击上方刷新重试。"
                                    : "没有匹配的群聊或联系人。"}
                                </div>
                              ) : (
                                <div className="max-h-[320px] divide-y divide-border/60 overflow-y-auto rounded-lg bg-background ring-1 ring-border">
                                  {filteredWaChats.map((chat) => {
                                    const bound = waChatByDetail.get(chat.externalId);
                                    const enabled = Boolean(bound?.enabled);
                                    const isGroup =
                                      chat.scopeType === "group" ||
                                      chat.externalId.endsWith("@g.us");
                                    const busy = busyToggleKeys.has(
                                      `${account.id}::${chat.externalId}`,
                                    );
                                    return (
                                      <div
                                        key={chat.externalId}
                                        className="flex flex-col gap-2 px-3 py-2.5"
                                      >
                                        <div className="flex items-center justify-between gap-2.5">
                                          <div className="flex min-w-0 items-center gap-2">
                                            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-surface text-muted-foreground">
                                              {isGroup ? (
                                                <UsersIcon className="size-3.5" />
                                              ) : (
                                                <MessageSquareIcon className="size-3.5" />
                                              )}
                                            </span>
                                            <div className="min-w-0">
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="truncate text-xs font-medium text-foreground">
                                                  {chat.name}
                                                </span>
                                                {renderScopeMetaBadges(bound)}
                                              </div>
                                            </div>
                                          </div>
                                          <div className="flex shrink-0 items-center gap-1.5">
                                            {enabled && bound && (
                                              <Button
                                                size="icon-xs"
                                                variant="ghost"
                                                aria-label={`编辑 ${chat.name}`}
                                                className="size-6 rounded-md text-muted-foreground hover:text-foreground"
                                                onClick={() =>
                                                  editingScopeId === bound.id
                                                    ? setEditingScopeId(null)
                                                    : startEditScope(bound)
                                                }
                                              >
                                                <PencilIcon className="size-3" />
                                              </Button>
                                            )}
                                            <Switch
                                              disabled={busy}
                                              checked={enabled}
                                              onCheckedChange={(checked) =>
                                                void handleDirectScopeToggle(
                                                  account,
                                                  chat,
                                                  checked,
                                                )
                                              }
                                              aria-label={`开关会话 ${chat.name}`}
                                            />
                                          </div>
                                        </div>
                                        {bound && renderScopeEditBar(bound)}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* 4. GitHub: Direct grouped switch list (Org / User -> Repos) */}
            {activeSource.id === "github" && activeAccount && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px] flex-1">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索 GitHub 组织、账号或仓库…"
                      className="h-8 rounded-lg bg-surface pl-8 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-surface p-0.5 ring-1 ring-border">
                    {(
                      [
                        ["all", "全部"],
                        ["enabled", "已启用"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilterMode(key)}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs transition-colors",
                          filterMode === key
                            ? "bg-background font-medium text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {isLoadingActiveCatalog && gitHubGroups.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl bg-surface/60 py-10 text-xs text-muted-foreground">
                    <Spinner className="size-3.5" />
                    <span>正在读取 GitHub 组织与仓库…</span>
                  </div>
                ) : hasActiveCatalogError && gitHubGroups.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-xl bg-surface/60 py-8 text-xs text-muted-foreground">
                    <span>暂时无法读取 GitHub 列表，请重试。</span>
                    <Button
                      size="xs"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => void loadAccountCatalog(activeAccount.id, true)}
                    >
                      重试
                    </Button>
                  </div>
                ) : (
                  (() => {
                    const q = searchQuery.trim().toLowerCase();
                    const visibleGroups = gitHubGroups
                      .map((group) => {
                        const ownerScopeBound = group.ownerScope
                          ? activeAccountScopeByDetail.get(
                              group.ownerScope.externalId,
                            )
                          : undefined;
                        const ownerEnabled = Boolean(ownerScopeBound?.enabled);
                        const enabledRepos = group.repos.filter(
                          (r) =>
                            activeAccountScopeByDetail.get(r.externalId)?.enabled,
                        );

                        if (
                          filterMode === "enabled" &&
                          !ownerEnabled &&
                          enabledRepos.length === 0
                        ) {
                          return null;
                        }

                        const baseRepos =
                          filterMode === "enabled" && !ownerEnabled
                            ? enabledRepos
                            : group.repos;

                        if (!q) {
                          return {
                            group,
                            ownerScopeBound,
                            ownerEnabled,
                            enabledRepoCount: enabledRepos.length,
                            matchedRepos: baseRepos,
                            autoExpand:
                              filterMode === "enabled" &&
                              !ownerEnabled &&
                              enabledRepos.length > 0,
                          };
                        }

                        const ownerMatches = group.owner.toLowerCase().includes(q);
                        const matchedRepos = ownerMatches
                          ? baseRepos
                          : baseRepos.filter(
                              (r) =>
                                getGitHubRepoShortName(r)
                                  .toLowerCase()
                                  .includes(q) ||
                                r.externalId.toLowerCase().includes(q),
                            );

                        if (!ownerMatches && matchedRepos.length === 0) {
                          return null;
                        }

                        return {
                          group,
                          ownerScopeBound,
                          ownerEnabled,
                          enabledRepoCount: enabledRepos.length,
                          matchedRepos,
                          autoExpand: !ownerMatches && matchedRepos.length > 0,
                        };
                      })
                      .filter((x): x is NonNullable<typeof x> => x !== null);

                    if (visibleGroups.length === 0) {
                      return (
                        <div className="rounded-xl bg-surface/60 py-8 text-center text-xs text-muted-foreground">
                          {filterMode === "enabled"
                            ? "当前空间尚未启用任何 GitHub 组织或仓库，切换到「全部」可直接开启。"
                            : "没有匹配的 GitHub 组织或仓库。"}
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-2">
                        {visibleGroups.map(
                          ({
                            group,
                            ownerScopeBound,
                            ownerEnabled,
                            enabledRepoCount,
                            matchedRepos,
                            autoExpand,
                          }) => {
                            const isOrg = group.ownerType === "Organization";
                            const expanded =
                              autoExpand || expandedGitHubOwners.has(group.key);
                            const ownerBusy = group.ownerScope
                              ? busyToggleKeys.has(
                                  `${activeAccount.id}::${group.ownerScope.externalId}`,
                                )
                              : false;

                            return (
                              <div
                                key={group.key}
                                className={cn(
                                  "overflow-hidden rounded-xl bg-surface ring-1 transition-colors",
                                  ownerEnabled
                                    ? "ring-foreground/20"
                                    : "ring-border/70",
                                )}
                              >
                                <div className="flex flex-col gap-2.5 px-4 py-3">
                                  <div className="flex items-center justify-between gap-3">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (matchedRepos.length === 0) return;
                                        setExpandedGitHubOwners((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(group.key)) {
                                            next.delete(group.key);
                                          } else {
                                            next.add(group.key);
                                          }
                                          return next;
                                        });
                                      }}
                                      className={cn(
                                        "flex min-w-0 flex-1 items-center gap-2 text-left",
                                        matchedRepos.length === 0 && "cursor-default",
                                      )}
                                    >
                                      {matchedRepos.length > 0 ? (
                                        expanded ? (
                                          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                        ) : (
                                          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                                        )
                                      ) : (
                                        <span className="size-3.5 shrink-0" />
                                      )}
                                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-background text-foreground ring-1 ring-border">
                                        {isOrg ? (
                                          <Building2Icon className="size-3.5" />
                                        ) : (
                                          <UserIcon className="size-3.5" />
                                        )}
                                      </span>
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="truncate text-sm font-medium text-foreground">
                                            {group.owner}
                                          </span>
                                          <Badge
                                            variant="secondary"
                                            className="h-5 rounded bg-background px-1.5 text-xs font-normal text-muted-foreground ring-1 ring-border"
                                          >
                                            {isOrg
                                              ? "组织"
                                              : group.isSelfUser
                                                ? "个人账号"
                                                : "协作方"}
                                          </Badge>
                                          {group.repos.length > 0 && (
                                            <span className="text-xs text-muted-foreground tabular-nums">
                                              {group.repos.length} 个仓库
                                            </span>
                                          )}
                                          {ownerEnabled && (
                                            <Badge
                                              variant="secondary"
                                              className="h-5 rounded bg-success/10 px-1.5 text-xs font-medium text-success-foreground"
                                            >
                                              {isOrg ? "整个组织" : "全部仓库"}
                                            </Badge>
                                          )}
                                          {!ownerEnabled && enabledRepoCount > 0 && (
                                            <Badge
                                              variant="secondary"
                                              className="h-5 rounded bg-info/10 px-1.5 text-xs font-medium text-info-foreground tabular-nums"
                                            >
                                              已启用 {enabledRepoCount}
                                            </Badge>
                                          )}
                                          {renderScopeMetaBadges(ownerScopeBound)}
                                        </div>
                                      </div>
                                    </button>

                                    <div className="flex shrink-0 items-center gap-1.5">
                                      {ownerEnabled && ownerScopeBound && (
                                        <Button
                                          size="icon-xs"
                                          variant="ghost"
                                          aria-label={`编辑 ${group.owner} 配置`}
                                          title="编辑归属主题与重要提醒词"
                                          className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                          onClick={() =>
                                            editingScopeId === ownerScopeBound.id
                                              ? setEditingScopeId(null)
                                              : startEditScope(ownerScopeBound)
                                          }
                                        >
                                          <PencilIcon className="size-3.5" />
                                        </Button>
                                      )}
                                      {group.ownerScope && (
                                        <Switch
                                          disabled={ownerBusy}
                                          checked={ownerEnabled}
                                          onCheckedChange={(checked) => {
                                            if (!group.ownerScope) return;
                                            const subScopes = group.repos
                                              .map((r) =>
                                                activeAccountScopeByDetail.get(
                                                  r.externalId,
                                                ),
                                              )
                                              .filter(
                                                (s): s is SpaceScope =>
                                                  Boolean(s),
                                              );
                                            void handleDirectScopeToggle(
                                              activeAccount,
                                              group.ownerScope,
                                              checked,
                                              {
                                                supersedeScopes: checked
                                                  ? subScopes
                                                  : undefined,
                                              },
                                            );
                                          }}
                                          aria-label={`开关 ${group.owner} ${isOrg ? "整个组织" : "全部仓库"}`}
                                        />
                                      )}
                                    </div>
                                  </div>
                                  {ownerEnabled &&
                                    ownerScopeBound &&
                                    renderScopeEditBar(ownerScopeBound)}
                                </div>

                                {expanded && matchedRepos.length > 0 && (
                                  <div className="divide-y divide-border/60 border-t border-border/70 bg-background/60">
                                    {matchedRepos.map((repo) => {
                                      const bound = activeAccountScopeByDetail.get(
                                        repo.externalId,
                                      );
                                      const repoEnabled = Boolean(bound?.enabled);
                                      const shortName =
                                        getGitHubRepoShortName(repo);
                                      const isPrivate = Boolean(
                                        repo.meta?.private,
                                      );
                                      const busy = busyToggleKeys.has(
                                        `${activeAccount.id}::${repo.externalId}`,
                                      );

                                      return (
                                        <div
                                          key={repo.externalId}
                                          className="flex flex-col gap-2 py-2.5 pr-4 pl-11"
                                        >
                                          <div className="flex items-center justify-between gap-3">
                                            <div className="flex min-w-0 items-center gap-2">
                                              <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground/80" />
                                              <span className="truncate text-xs font-medium text-foreground">
                                                {shortName}
                                              </span>
                                              {isPrivate && (
                                                <LockIcon
                                                  aria-label="私有仓库"
                                                  className="size-3 shrink-0 text-muted-foreground/70"
                                                />
                                              )}
                                              {!ownerEnabled &&
                                                renderScopeMetaBadges(bound)}
                                            </div>

                                            <div className="flex shrink-0 items-center gap-1.5">
                                              {ownerEnabled ? (
                                                <span className="text-xs text-muted-foreground">
                                                  {isOrg
                                                    ? "已随组织启用"
                                                    : "已随账号启用"}
                                                </span>
                                              ) : (
                                                <>
                                                  {repoEnabled && bound && (
                                                    <Button
                                                      size="icon-xs"
                                                      variant="ghost"
                                                      aria-label={`编辑 ${shortName}`}
                                                      title="编辑归属主题与重要提醒词"
                                                      className="size-6 rounded-md text-muted-foreground hover:text-foreground"
                                                      onClick={() =>
                                                        editingScopeId ===
                                                        bound.id
                                                          ? setEditingScopeId(
                                                              null,
                                                            )
                                                          : startEditScope(bound)
                                                      }
                                                    >
                                                      <PencilIcon className="size-3" />
                                                    </Button>
                                                  )}
                                                  <Switch
                                                    disabled={busy}
                                                    checked={repoEnabled}
                                                    onCheckedChange={(checked) =>
                                                      void handleDirectScopeToggle(
                                                        activeAccount,
                                                        repo,
                                                        checked,
                                                      )
                                                    }
                                                    aria-label={`开关仓库 ${shortName}`}
                                                  />
                                                </>
                                              )}
                                            </div>
                                          </div>
                                          {!ownerEnabled &&
                                            bound &&
                                            renderScopeEditBar(bound)}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          },
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
            )}

            {/* 5. Asana: Direct workspace-grouped project switch list */}
            {activeSource.id === "asana" && activeAccount && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px] flex-1">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索 Asana 工作区或项目…"
                      className="h-8 rounded-lg bg-surface pl-8 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-surface p-0.5 ring-1 ring-border">
                    {(
                      [
                        ["all", "全部"],
                        ["enabled", "已启用"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilterMode(key)}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs transition-colors",
                          filterMode === key
                            ? "bg-background font-medium text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {isLoadingActiveCatalog && asanaGroups.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl bg-surface/60 py-10 text-xs text-muted-foreground">
                    <Spinner className="size-3.5" />
                    <span>正在读取 Asana 项目列表…</span>
                  </div>
                ) : hasActiveCatalogError && asanaGroups.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-xl bg-surface/60 py-8 text-xs text-muted-foreground">
                    <span>暂时无法读取 Asana 项目，请重试。</span>
                    <Button
                      size="xs"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => void loadAccountCatalog(activeAccount.id, true)}
                    >
                      重试
                    </Button>
                  </div>
                ) : (
                  (() => {
                    const q = searchQuery.trim().toLowerCase();
                    const visibleGroups = asanaGroups
                      .map((group) => {
                        const projects = group.projects.filter(
                          ({ descriptor, projectName }) => {
                            const enabled = Boolean(
                              activeAccountScopeByDetail.get(
                                descriptor.externalId,
                              )?.enabled,
                            );
                            if (filterMode === "enabled" && !enabled) {
                              return false;
                            }
                            if (!q) return true;
                            return (
                              projectName.toLowerCase().includes(q) ||
                              group.workspaceName.toLowerCase().includes(q)
                            );
                          },
                        );
                        if (projects.length === 0) return null;
                        return { ...group, projects };
                      })
                      .filter((x): x is NonNullable<typeof x> => x !== null);

                    if (visibleGroups.length === 0) {
                      return (
                        <div className="rounded-xl bg-surface/60 py-8 text-center text-xs text-muted-foreground">
                          {filterMode === "enabled"
                            ? "当前空间尚未启用任何 Asana 项目，切换到「全部」可直接开启。"
                            : "没有匹配的 Asana 项目。"}
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-2.5">
                        {visibleGroups.map((group) => {
                          const enabledInWs = group.projects.filter(
                            ({ descriptor }) =>
                              activeAccountScopeByDetail.get(
                                descriptor.externalId,
                              )?.enabled,
                          ).length;
                          return (
                            <div
                              key={group.workspaceName}
                              className="overflow-hidden rounded-xl bg-surface ring-1 ring-border/70"
                            >
                              <div className="flex items-center justify-between border-b border-border/70 px-4 py-2">
                                <span className="truncate text-xs font-semibold text-foreground">
                                  {group.workspaceName}
                                </span>
                                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                  已启用 {enabledInWs} / {group.projects.length}
                                </span>
                              </div>
                              <div className="divide-y divide-border/60">
                                {group.projects.map(
                                  ({ descriptor, projectName }) => {
                                    const bound = activeAccountScopeByDetail.get(
                                      descriptor.externalId,
                                    );
                                    const enabled = Boolean(bound?.enabled);
                                    const busy = busyToggleKeys.has(
                                      `${activeAccount.id}::${descriptor.externalId}`,
                                    );
                                    return (
                                      <div
                                        key={descriptor.externalId}
                                        className="flex flex-col gap-2 px-4 py-2.5"
                                      >
                                        <div className="flex items-center justify-between gap-3">
                                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                            <span className="truncate text-sm font-medium text-foreground">
                                              {projectName}
                                            </span>
                                            {renderScopeMetaBadges(bound)}
                                          </div>
                                          <div className="flex shrink-0 items-center gap-1.5">
                                            {enabled && bound && (
                                              <Button
                                                size="icon-xs"
                                                variant="ghost"
                                                aria-label={`编辑 ${projectName}`}
                                                title="编辑归属主题与重要提醒词"
                                                className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                                onClick={() =>
                                                  editingScopeId === bound.id
                                                    ? setEditingScopeId(null)
                                                    : startEditScope(bound)
                                                }
                                              >
                                                <PencilIcon className="size-3.5" />
                                              </Button>
                                            )}
                                            <Switch
                                              disabled={busy}
                                              checked={enabled}
                                              onCheckedChange={(checked) =>
                                                void handleDirectScopeToggle(
                                                  activeAccount,
                                                  descriptor,
                                                  checked,
                                                )
                                              }
                                              aria-label={`开关项目 ${projectName}`}
                                            />
                                          </div>
                                        </div>
                                        {bound && renderScopeEditBar(bound)}
                                      </div>
                                    );
                                  },
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()
                )}
              </div>
            )}

            {/* 6. MCP Tools: Direct tool switch list + batch toggle */}
            {activeSource.id === "mcp-bridge" && activeAccount && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[180px] flex-1">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索 MCP 工具名称或说明…"
                      className="h-8 rounded-lg bg-surface pl-8 text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-surface p-0.5 ring-1 ring-border">
                    {(
                      [
                        ["all", "全部"],
                        ["enabled", "已启用"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilterMode(key)}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-xs transition-colors",
                          filterMode === key
                            ? "bg-background font-medium text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {mcpTools.length > 0 && (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busyToggleKeys.has(`${activeAccount.id}::mcp-batch`)}
                      className="h-8 rounded-lg px-2.5 text-xs"
                      onClick={() => {
                        const allEnabled = mcpTools.every(
                          (t) =>
                            activeAccountScopeByDetail.get(t.externalId)
                              ?.enabled,
                        );
                        void handleMcpBatchToggle(!allEnabled);
                      }}
                    >
                      {mcpTools.every(
                        (t) =>
                          activeAccountScopeByDetail.get(t.externalId)?.enabled,
                      )
                        ? "全部停用"
                        : "全部开启"}
                    </Button>
                  )}
                </div>

                {isLoadingActiveCatalog && mcpTools.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl bg-surface/60 py-10 text-xs text-muted-foreground">
                    <Spinner className="size-3.5" />
                    <span>正在读取 MCP 工具列表…</span>
                  </div>
                ) : hasActiveCatalogError && mcpTools.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-xl bg-surface/60 py-8 text-xs text-muted-foreground">
                    <span>暂时无法连接该 MCP 服务，请检查配置或重试。</span>
                    <Button
                      size="xs"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => void loadAccountCatalog(activeAccount.id, true)}
                    >
                      重试
                    </Button>
                  </div>
                ) : (
                  (() => {
                    const q = searchQuery.trim().toLowerCase();
                    const visibleTools = mcpTools.filter((item) => {
                      const enabled = Boolean(
                        activeAccountScopeByDetail.get(item.externalId)?.enabled,
                      );
                      if (filterMode === "enabled" && !enabled) return false;
                      if (!q) return true;
                      const parsed = parseMcpToolLabel(item);
                      return (
                        parsed.toolName.toLowerCase().includes(q) ||
                        parsed.description.toLowerCase().includes(q)
                      );
                    });

                    if (visibleTools.length === 0) {
                      return (
                        <div className="rounded-xl bg-surface/60 py-8 text-center text-xs text-muted-foreground">
                          {filterMode === "enabled"
                            ? "当前空间尚未启用任何工具，切换到「全部」可直接开启。"
                            : "该 MCP 服务下没有匹配的工具。"}
                        </div>
                      );
                    }

                    return (
                      <div className="divide-y divide-border/60 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
                        {visibleTools.map((item) => {
                          const bound = activeAccountScopeByDetail.get(
                            item.externalId,
                          );
                          const enabled = Boolean(bound?.enabled);
                          const parsed = parseMcpToolLabel(item);
                          const busy = busyToggleKeys.has(
                            `${activeAccount.id}::${item.externalId}`,
                          );
                          return (
                            <div
                              key={item.externalId}
                              className="flex items-center justify-between gap-3 px-4 py-2.5"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate font-mono text-xs font-medium text-foreground">
                                    {parsed.toolName}
                                  </span>
                                  {parsed.readOnly === true && (
                                    <Badge
                                      variant="secondary"
                                      className="h-5 rounded bg-background px-1.5 text-xs font-normal text-muted-foreground ring-1 ring-border"
                                    >
                                      只读
                                    </Badge>
                                  )}
                                  {parsed.readOnly === false && (
                                    <Badge
                                      variant="secondary"
                                      className="h-5 rounded bg-warning/15 px-1.5 text-xs font-normal text-warning-foreground"
                                    >
                                      需确认
                                    </Badge>
                                  )}
                                </div>
                                {parsed.description && (
                                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                                    {parsed.description}
                                  </div>
                                )}
                              </div>
                              <Switch
                                disabled={busy}
                                checked={enabled}
                                onCheckedChange={(checked) =>
                                  void handleDirectScopeToggle(
                                    activeAccount,
                                    item,
                                    checked,
                                  )
                                }
                                aria-label={`开关工具 ${parsed.toolName}`}
                              />
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()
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
        title="移除文件夹？"
        description={
          confirmRemoveScope
            ? `确定从「${space.name}」空间移除「${confirmRemoveScope.name}」吗？`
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
