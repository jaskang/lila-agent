import type { ScopeDescriptor } from "@lila/protocol";
import { FolderPlusIcon, PencilIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChannelGlyph } from "@/components/icons/brand-icons";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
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
import { type SpaceScope, useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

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
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);

  const [manualPath, setManualPath] = useState("");
  const [binding, setBinding] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const [remoteScopes, setRemoteScopes] = useState<ScopeDescriptor[]>([]);
  const scopeRequest = useRef(0);
  const [urgentKeywords, setUrgentKeywords] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState("all");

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
  const connectedAccounts = connectorAccounts.filter((account) => account.authState === "connected");
  const selectedAccount = connectedAccounts.find((account) => account.id === selectedAccountId);
  const canSync = space.scopes.some(
    (scope) => scope.enabled && (
      scope.icon === "github" || scope.icon === "asana" || scope.icon === "mail"
    ),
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
      setManualPath((current) => current.trim() === path ? "" : current);
    }
    setBinding(false);
  };

  const handleFetchAccountScopes = async (accountId: string) => {
    const request = ++scopeRequest.current;
    setSelectedAccountId(accountId);
    setRemoteScopes([]);
    setRemoteError(false);
    setLoadingRemote(Boolean(accountId));
    if (!accountId) return;
    try {
      const list = await listConnectorAccountScopes(accountId);
      if (scopeRequest.current === request) setRemoteScopes(list);
    } catch {
      if (scopeRequest.current === request) setRemoteError(true);
    } finally {
      if (scopeRequest.current === request) setLoadingRemote(false);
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
    space.scopes.filter((scope) => scope.accountId === selectedAccount?.id).map((scope) => scope.detail),
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            「{space.name}」数据源与本地工作区
          </span>
          <Badge
            variant="secondary"
            className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground"
          >
            仅作用于当前空间
          </Badge>
          {lastSyncedLabel && (
            <span className="text-[11px] text-muted-foreground/75 tabular-nums">
              上次同步：{lastSyncedLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {coreStatus === "connected" && (
            <Button
              variant="secondary"
              size="xs"
              disabled={syncing || !canSync}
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
          {Boolean(window.lila?.pickDirectory) && (
            <Button
              size="xs"
              disabled={binding}
              className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
              onClick={() => void handlePickDirectory()}
            >
              <FolderPlusIcon className="size-3.5" />
              <span>选择本地目录</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="xs"
            className="h-[26px] rounded-lg px-2.5 text-xs"
            onClick={() => openAppSettings("accounts")}
          >
            管理全局账号授权
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[760px] flex-col gap-5">
          <p className="text-[12.5px] text-muted-foreground">
            绑定本地目录供工程师使用，或从已连接的账号中选择当前空间要关注的资源。
          </p>

          {/* Local workspace quick bind */}
          <div className="flex items-center gap-2 rounded-xl bg-surface p-3">
            <Input
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleBindManual();
                }
              }}
              aria-label="本地目录的绝对路径"
              placeholder="本地目录的绝对路径"
              className="h-8 flex-1 rounded-lg bg-background font-mono text-xs"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={binding || !manualPath.trim()}
              className="h-8 shrink-0 rounded-lg px-3 text-xs"
              onClick={() => void handleBindManual()}
            >
              绑定目录
            </Button>
          </div>

          {/* Remote connector scope browser */}
          {coreStatus === "connected" && connectedAccounts.length > 0 && (
            <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-foreground">
                  从已授权外部账号勾选关注范围
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <NativeSelect
                    size="sm"
                    aria-label="外部账号"
                    value={selectedAccount?.id ?? ""}
                    onChange={(e) =>
                      void handleFetchAccountScopes(e.target.value)
                    }
                    className="w-[180px] bg-background text-xs"
                  >
                    <NativeSelectOption value="">
                      选择外部账号…
                    </NativeSelectOption>
                    {connectedAccounts.map((acc) => (
                      <NativeSelectOption key={acc.id} value={acc.id}>
                        {acc.displayName}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>

                  {space.topics.length > 1 && (
                    <NativeSelect
                      size="sm"
                      aria-label="数据源所属主题"
                      value={selectedTopicId}
                      onChange={(e) => setSelectedTopicId(e.target.value)}
                      className="w-[120px] bg-background text-xs"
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
                </div>
              </div>

              {selectedAccount && (
                <>
                  <Input
                    value={urgentKeywords}
                    onChange={(e) => setUrgentKeywords(e.target.value)}
                    aria-label="优先提醒关键词（可选）"
                    placeholder="优先提醒关键词（可选，逗号分隔）"
                    className="h-7 rounded-lg bg-background text-xs"
                  />

                  {loadingRemote ? (
                    <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                      <Spinner className="size-3.5" />
                      <span role="status">正在读取可绑定的资源…</span>
                    </div>
                  ) : remoteError ? (
                    <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                      <span role="status">暂时无法读取该账号的资源。</span>
                      <Button variant="outline" size="xs" onClick={() => void handleFetchAccountScopes(selectedAccount.id)}>
                        重试
                      </Button>
                    </div>
                  ) : remoteScopes.length === 0 ? (
                    <div className="py-2 text-xs text-muted-foreground">
                      未发现可绑定的远端范围。
                    </div>
                  ) : (
                    <div className="flex max-h-[220px] flex-col gap-1.5 overflow-y-auto pr-1">
                      {remoteScopes.map((item) => {
                        const alreadyBound = boundExternalIds.has(
                          item.externalId,
                        );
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
                                {item.scopeType} · {item.externalId}
                              </div>
                            </div>
                            <Button
                              size="xs"
                              variant={alreadyBound ? "secondary" : "default"}
                              disabled={alreadyBound}
                              className="h-6 shrink-0 rounded-md px-2.5 text-[11px]"
                              onClick={() =>
                                void bindExternalScope({
                                  accountId: selectedAccount.id,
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
                              {alreadyBound ? "已绑定" : "绑定"}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Bound scopes list */}
          <div className="flex flex-col gap-2">
            {space.scopes.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground/75">
                暂未绑定本地工作区或外部数据源。
              </div>
            ) : (
              space.scopes.map((sc) => {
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
                                高优词：{sc.urgentKeywords.join("、")}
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
                          title="编辑归属主题与提醒关键词"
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
                          aria-label={`解绑 ${sc.name}`}
                          className="size-7 rounded-md text-muted-foreground hover:text-destructive-foreground"
                          onClick={() => setConfirmRemoveScope(sc)}
                        >
                          <Trash2Icon className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5 pl-[42px]">
                        {space.topics.length > 1 && (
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
                            placeholder="高优穿透关键词（逗号分隔，留空则仅静默入库）"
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
              })
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRemoveScope !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmRemoveScope(null);
        }}
        title="解绑此数据源？"
        description={
          confirmRemoveScope
            ? `将从「${space.name}」空间解绑「${confirmRemoveScope.name}」。已同步的历史动态会保留，后续将不再采集。`
            : ""
        }
        confirmLabel="确认解绑"
        onConfirm={() => {
          if (confirmRemoveScope) removeScope(confirmRemoveScope.id);
        }}
      />
    </div>
  );
}
