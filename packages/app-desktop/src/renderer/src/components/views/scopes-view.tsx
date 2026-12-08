import type { ScopeDescriptor } from "@lila/protocol";
import { FolderPlusIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ChannelGlyph } from "@/components/icons/brand-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function ScopesView() {
  const space = useActiveSpace();
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const toggleScope = useWorkspaceStore((s) => s.toggleScope);
  const removeScope = useWorkspaceStore((s) => s.removeScope);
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
  const [remoteScopes, setRemoteScopes] = useState<ScopeDescriptor[]>([]);
  const [urgentKeywords, setUrgentKeywords] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState("all");

  const handlePickDirectory = async () => {
    const picked = await window.lila?.pickDirectory?.();
    if (picked) {
      setBinding(true);
      await bindLocalWorkspace(picked);
      setBinding(false);
    }
  };

  const handleBindManual = async () => {
    if (!manualPath.trim()) return;
    setBinding(true);
    await bindLocalWorkspace(manualPath.trim());
    setManualPath("");
    setBinding(false);
  };

  const handleFetchAccountScopes = async (accountId: string) => {
    setSelectedAccountId(accountId);
    setRemoteScopes([]);
    if (!accountId) return;
    setLoadingRemote(true);
    try {
      const list = await listConnectorAccountScopes(accountId);
      setRemoteScopes(list);
    } finally {
      setLoadingRemote(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    await syncActiveSpaceNow();
    setSyncing(false);
  };

  const boundExternalIds = new Set(space.scopes.map((s) => s.detail));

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
        </div>
        <div className="flex items-center gap-1.5">
          {coreStatus === "connected" && (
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
            为「{space.name}」空间绑定本地代码仓库目录（OS 沙箱写保护），或从已全局授权的 GitHub / Asana / Email 账号中勾选关注范围。
          </p>

          {/* Local workspace quick bind */}
          <div className="flex items-center gap-2 rounded-xl bg-surface p-3">
            <Input
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && manualPath.trim()) {
                  e.preventDefault();
                  void handleBindManual();
                }
              }}
              placeholder="输入本地代码目录绝对路径（如 /Users/you/code/my-app）…"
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
          {coreStatus === "connected" && connectorAccounts.length > 0 && (
            <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-foreground">
                  从已授权外部账号勾选关注范围
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <NativeSelect
                    size="sm"
                    value={selectedAccountId}
                    onChange={(e) =>
                      void handleFetchAccountScopes(e.target.value)
                    }
                    className="w-[180px] bg-background text-xs"
                  >
                    <NativeSelectOption value="">
                      选择外部账号…
                    </NativeSelectOption>
                    {connectorAccounts.map((acc) => (
                      <NativeSelectOption key={acc.id} value={acc.id}>
                        {acc.displayName}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>

                  {space.topics.length > 1 && (
                    <NativeSelect
                      size="sm"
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

              {selectedAccountId && (
                <>
                  <Input
                    value={urgentKeywords}
                    onChange={(e) => setUrgentKeywords(e.target.value)}
                    placeholder="可选：高优穿透关键词（逗号分隔，如 线上故障, 紧急, 陈总）"
                    className="h-7 rounded-lg bg-background text-xs"
                  />

                  {loadingRemote ? (
                    <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                      <Spinner className="size-3.5" />
                      <span>正在拉取远端可选资源列表…</span>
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
                                  accountId: selectedAccountId,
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
              space.scopes.map((sc) => (
                <div
                  key={sc.id}
                  className="flex items-center justify-between gap-3.5 rounded-xl bg-surface px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-md bg-background text-foreground ring-1 ring-border">
                      <ChannelGlyph icon={sc.icon} />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-medium text-foreground">
                        {sc.name}
                      </div>
                      <div className="truncate font-mono text-xs text-muted-foreground">
                        {sc.detail}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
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
                      onClick={() => removeScope(sc.id)}
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
