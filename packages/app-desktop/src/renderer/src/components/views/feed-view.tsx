import type { ExternalEventRecord } from "@lila/protocol";
import { coreClient } from "@/lib/core-client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PlugIcon, RefreshCwIcon, SparklesIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ChannelGlyph } from "@/components/icons/brand-icons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { DetailFeed } from "@/components/views/feed/detail-feed";
import { WhatsAppFeed } from "@/components/views/feed/whatsapp-feed";
import { extractWhatsAppContactNames } from "@/lib/contact-display";
import { formatRelativeTime } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  isDesktopOffline,
  type ChannelIcon,
  type SpaceEvent,
  useActiveSpace,
  useWorkspaceStore,
} from "@/store/workspace-store";

type ChannelTabId = "whatsapp" | "github" | "asana" | "email";

function normalizeEventChannel(ev: SpaceEvent): ChannelTabId | null {
  const cid = ev.connectorId?.toLowerCase();
  if (cid === "whatsapp" || ev.icon === "whatsapp") return "whatsapp";
  if (cid === "github" || ev.icon === "github") return "github";
  if (cid === "asana" || ev.icon === "asana") return "asana";
  if (cid === "email" || ev.icon === "mail") return "email";
  return null;
}

function normalizeFilterToTab(feedFilter: string): ChannelTabId | null {
  const lower = feedFilter.toLowerCase();
  if (lower === "whatsapp") return "whatsapp";
  if (lower === "github") return "github";
  if (lower === "asana") return "asana";
  if (lower === "email") return "email";
  return null;
}

const CHANNEL_META: Array<{
  id: ChannelTabId;
  label: string;
  icon: ChannelIcon;
}> = [
  { id: "whatsapp", label: "WhatsApp", icon: "whatsapp" },
  { id: "github", label: "GitHub", icon: "github" },
  { id: "asana", label: "Asana", icon: "asana" },
  { id: "email", label: "Email", icon: "mail" },
];

export function FeedView() {
  const space = useActiveSpace();
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const offline = useWorkspaceStore(isDesktopOffline);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const feedFilter = useWorkspaceStore((s) => s.feedFilter);
  const setFeedFilter = useWorkspaceStore((s) => s.setFeedFilter);
  const setView = useWorkspaceStore((s) => s.setView);
  const fillComposer = useWorkspaceStore((s) => s.fillComposer);
  const setComposerQuote = useWorkspaceStore((s) => s.setComposerQuote);
  const syncActiveSpaceNow = useWorkspaceStore((s) => s.syncActiveSpaceNow);
  const runScheduleNow = useWorkspaceStore((s) => s.runScheduleNow);
  const setWhatsAppContactAlias = useWorkspaceStore(
    (s) => s.setWhatsAppContactAlias,
  );

  const eventId = useWorkspaceStore((s) => s.eventTargetId);
  const [record, setRecord] = useState<ExternalEventRecord | null | undefined>();
  const cached = space.events.find((ev) => ev.id === eventId);
  const target =
    cached ?? (record && record.id === eventId && record.spaceId === space.id ? record : undefined);
  useEffect(() => {
    if (!eventId || cached) return;
    let active = true;
    setRecord(undefined);
    void coreClient
      .request<{ event: ExternalEventRecord | null }>({
        type: "event.get",
        spaceId: space.id,
        eventId,
      })
      .then((res) => {
        if (active) setRecord(res.event);
      })
      .catch(() => {
        if (active) setRecord(null);
      });
    return () => {
      active = false;
    };
  }, [space.id, eventId, !!cached]);
  useEffect(() => {
    if (target?.connectorId) setFeedFilter(target.connectorId);
  }, [target?.connectorId, setFeedFilter]);

  const contactNames = useMemo(
    () => extractWhatsAppContactNames(connectorAccounts),
    [connectorAccounts],
  );

  const workerBots = space.bots.filter(
    (b) => !(b.isLead ?? b.id.startsWith("lead")),
  );

  const hasSources = space.scopes.some((sc) =>
    sc.enabled && ["mail", "github", "asana", "whatsapp"].includes(sc.icon),
  );
  const [syncing, setSyncing] = useState(false);
  const [digesting, setDigesting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!space.lastSyncedAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [space.lastSyncedAt]);

  const lastSyncedLabel = formatRelativeTime(space.lastSyncedAt, nowMs);

  // Determine visible channels (based on events or enabled scopes)
  const channelTabs = useMemo(() => {
    const countsByChannel: Record<
      ChannelTabId,
      { total: number; undigested: number }
    > = {
      whatsapp: { total: 0, undigested: 0 },
      github: { total: 0, undigested: 0 },
      asana: { total: 0, undigested: 0 },
      email: { total: 0, undigested: 0 },
    };

    for (const ev of space.events) {
      const ch = normalizeEventChannel(ev);
      if (!ch) continue;
      countsByChannel[ch].total += 1;
      if (!ev.digested) countsByChannel[ch].undigested += 1;
    }

    const enabledScopeChannels = new Set<ChannelTabId>();
    for (const sc of space.scopes) {
      if (!sc.enabled) continue;
      if (sc.connectorId === "whatsapp" || sc.icon === "whatsapp") {
        enabledScopeChannels.add("whatsapp");
      } else if (sc.connectorId === "github" || sc.icon === "github") {
        enabledScopeChannels.add("github");
      } else if (sc.connectorId === "asana" || sc.icon === "asana") {
        enabledScopeChannels.add("asana");
      } else if (sc.connectorId === "email" || sc.icon === "mail") {
        enabledScopeChannels.add("email");
      }
    }

    const visibleChannels = CHANNEL_META.filter(
      (meta) =>
        countsByChannel[meta.id].total > 0 || enabledScopeChannels.has(meta.id),
    );

    return {
      countsByChannel,
      visibleChannels,
    };
  }, [space.events, space.scopes]);

  const requestedTab = normalizeFilterToTab(feedFilter);
  const activeTab: ChannelTabId | null = useMemo(() => {
    if (
      requestedTab &&
      channelTabs.visibleChannels.some((c) => c.id === requestedTab)
    ) {
      return requestedTab;
    }
    const firstWithEvents = channelTabs.visibleChannels.find(
      (c) => channelTabs.countsByChannel[c.id].total > 0,
    );
    return firstWithEvents?.id ?? channelTabs.visibleChannels[0]?.id ?? null;
  }, [channelTabs, requestedTab]);

  useEffect(() => {
    if (activeTab && !requestedTab && !eventId) setFeedFilter(activeTab);
  }, [activeTab, requestedTab, eventId, setFeedFilter]);

  const channelEvents = useMemo(() => {
    if (!activeTab) return [];
    return space.events.filter((ev) => normalizeEventChannel(ev) === activeTab);
  }, [activeTab, space.events]);

  const handleSync = async () => {
    setSyncing(true);
    await syncActiveSpaceNow();
    setSyncing(false);
  };

  const handleDigest = async () => {
    setDigesting(true);
    await runScheduleNow();
    setDigesting(false);
  };

  const openOriginalUrl = (url: string) => {
    if (window.lila?.openExternal) {
      void window.lila.openExternal(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="@container/feed flex h-full min-h-0 flex-col">
      <Dialog
        open={!!eventId}
        onOpenChange={(open) => {
          if (!open) useWorkspaceStore.setState({ eventTargetId: undefined });
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">{target?.title || "高优动态"}</DialogTitle>
            <DialogDescription>
              {target
                ? [
                    target.connectorId,
                    target.author,
                    target.occurredAt && new Date(target.occurredAt).toLocaleString(),
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : space.name}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[55vh] overflow-y-auto whitespace-pre-wrap wrap-anywhere text-sm">
            {target
              ? target.body
              : record === null
                ? "无法读取这条动态，可能已移除或连接已中断。"
                : "正在读取动态…"}
          </div>
          {target?.rawUrl && (
            <Button onClick={() => openOriginalUrl(target.rawUrl!)}>打开原文</Button>
          )}
        </DialogContent>
      </Dialog>
      {/* Unified Single Top Bar: Title + Channel Tabs (no "All") + Actions */}
      <div className="flex min-h-11 flex-wrap shrink-0 items-center justify-between gap-2 py-1 px-4 shadow-[inset_0_-1px_0_var(--border)] md:px-5">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-3">
          <span className="shrink-0 text-base font-semibold tracking-tight">
            外部动态
          </span>

          {channelTabs.visibleChannels.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-0.5">
              {channelTabs.visibleChannels.map((meta) => {
                const active = activeTab === meta.id;
                const counts = channelTabs.countsByChannel[meta.id];
                return (
                  <button
                    key={meta.id}
                    aria-pressed={active}
                    aria-label={`${meta.label}，${counts.undigested} 条未汇总`}
                    title={`${counts.undigested} 条未汇总，已加载 ${counts.total} 条`}
                    type="button"
                    onClick={() => setFeedFilter(meta.id)}
                    className={cn(
                      "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
                      active
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <ChannelGlyph icon={meta.icon} className="size-3.5" />
                    <span>{meta.label}</span>
                    {counts.undigested > 0 ? (
                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-info/15 px-1 text-xs font-medium text-info-foreground tabular-nums">
                        {counts.undigested}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {lastSyncedLabel && (
            <span className="hidden text-xs text-muted-foreground/75 tabular-nums lg:inline">
              {lastSyncedLabel}同步
            </span>
          )}
          {hasSources && coreStatus === "connected" && (
            <Button
              variant="outline"
              size="sm"
              disabled={syncing || digesting || offline}
              className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
              onClick={() => void handleSync()}
            >
              {syncing ? (
                <Spinner className="size-3.5" />
              ) : (
                <RefreshCwIcon className="size-3.5" />
              )}
              <span>{syncing ? "同步中" : "立即同步"}</span>
            </Button>
          )}
          {(hasSources || space.events.some((ev) => !ev.digested)) && (
            <Button
              size="sm"
              disabled={digesting || syncing || offline}
              className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
              title="汇总全部渠道最多 100 条未汇总动态，并将本批标记为已汇总"
              onClick={() => void handleDigest()}
            >
              {digesting ? (
                <Spinner className="size-3.5" />
              ) : (
                <SparklesIcon className="size-3.5" />
              )}
              <span>生成全空间简报</span>
            </Button>
          )}
        </div>
      </div>

      {!!space.syncErrors?.length && (
        <div role="status" className="mx-5 mt-3 rounded-lg bg-warning/10 p-3 text-xs wrap-anywhere text-warning-foreground">
          部分来源未同步。{space.syncErrors.join("、")}
        </div>
      )}
      {/* Main Content Area: Channel-Native Views */}
      {!activeTab || space.events.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-sm font-medium text-foreground">
            {hasSources ? "暂无已采集的外部动态" : "还没有连接外部动态来源"}
          </p>
          <p className="max-w-[420px] text-xs leading-relaxed text-muted-foreground">
            {hasSources ? "可以立即同步，或等待下一次自动采集。" : "连接 WhatsApp、GitHub、Asana 或邮箱后，新动态会汇总在这里。"}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => setView("scopes")}
          >
            <PlugIcon className="size-3.5" />
            <span>{hasSources ? "管理空间连接" : "连接第一个来源"}</span>
          </Button>
        </div>
      ) : activeTab === "whatsapp" ? (
        <WhatsAppFeed
          events={channelEvents}
          scopes={space.scopes}
          contactNames={contactNames}
          workerBots={workerBots}
          onRenameContact={setWhatsAppContactAlias}
          onQuote={(label, rawText) => {
            const trimmed = rawText.trim();
            const snippet = trimmed.slice(0, 140).replace(/\n+/g, " ");
            setComposerQuote(
              {
                label,
                snippet: `${snippet}${trimmed.length > 140 ? "…" : ""}`,
                fullText: trimmed,
                sourceKind: "event",
              },
              { returnContext: { label, actionHint: "引用追问" } },
            );
          }}
          onAskLila={(prompt) =>
            fillComposer(prompt, {
              returnContext: { label: "WhatsApp", actionHint: "已填入草稿" },
            })
          }
          onAssignBot={(botName, prompt) =>
            fillComposer(prompt, {
              returnContext: { label: "WhatsApp", actionHint: `交给 ${botName}` },
            })
          }
        />
      ) : (
        <DetailFeed
          key={activeTab}
          channelMode={activeTab}
          events={channelEvents}
          scopes={space.scopes}
          contactNames={contactNames}
          workerBots={workerBots}
          onOpenExternal={openOriginalUrl}
          onQuote={(label, rawText) => {
            const trimmed = rawText.trim();
            const snippet = trimmed.slice(0, 140).replace(/\n+/g, " ");
            setComposerQuote(
              {
                label,
                snippet: `${snippet}${trimmed.length > 140 ? "…" : ""}`,
                fullText: trimmed,
                sourceKind: "event",
              },
              { returnContext: { label, actionHint: "引用追问" } },
            );
          }}
          onAskLila={(prompt) => {
            const channelLabel =
              CHANNEL_META.find((c) => c.id === activeTab)?.label ?? "外部动态";
            fillComposer(prompt, {
              returnContext: { label: channelLabel, actionHint: "已填入草稿" },
            });
          }}
          onAssignBot={(botName, prompt) => {
            const channelLabel =
              CHANNEL_META.find((c) => c.id === activeTab)?.label ?? "外部动态";
            fillComposer(prompt, {
              returnContext: { label: channelLabel, actionHint: `交给 ${botName}` },
            });
          }}
        />
      )}
    </div>
  );
}
