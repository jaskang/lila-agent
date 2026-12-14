import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { offlinePreview, selectRightClosed } from "@/store/workspace-store";
import { useEffect, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { ChatView } from "@/components/chat/chat-view";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { LeftNav } from "@/components/layout/left-nav";
import { RightPane } from "@/components/layout/right-pane";
import { TopTitlebar } from "@/components/layout/top-titlebar";
import { SourceMessageDialog } from "@/components/overlays/source-message-dialog";
import { TaskTraceSheet } from "@/components/overlays/task-trace-sheet";
import { WorkspaceDialogs } from "@/components/overlays/workspace-dialogs";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { AppSettingsView } from "@/components/views/app-settings-view";
import { FeedView } from "@/components/views/feed-view";
import { MemoriesView } from "@/components/views/memories-view";
import { ScopesView } from "@/components/views/scopes-view";
import { SpaceSettingsView } from "@/components/views/space-settings-view";
import { coreClient } from "@/lib/core-client";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function App() {
  const view = useWorkspaceStore((s) => s.view);
  const appSettingsOpen = useWorkspaceStore((s) => s.appSettingsOpen);
  const activeSpace = useActiveSpace();
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
  const rightClosed = useWorkspaceStore(selectRightClosed);
  const compact = useWorkspaceStore((s) => s.compactLayout);
  const isDesktop = window.lila !== undefined;
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const coreSynced = useWorkspaceStore((s) => s.coreSynced);
  const hasHydratedOnce = useWorkspaceStore((s) => s.hasHydratedOnce);
  const lastCoreSyncAt = useWorkspaceStore((s) => s.lastCoreSyncAt);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setCoreStatus = useWorkspaceStore((s) => s.setCoreStatus);
  const setCoreUrl = useWorkspaceStore((s) => s.setCoreUrl);
  const bootstrapFromCore = useWorkspaceStore((s) => s.bootstrapFromCore);
  const handleCoreEvent = useWorkspaceStore((s) => s.handleCoreEvent);
  const syncSystemTheme = useWorkspaceStore((s) => s.syncSystemTheme);
  const toggleLeft = useWorkspaceStore((s) => s.toggleLeft);
  const toggleRight = useWorkspaceStore((s) => s.toggleRight);
  const focusComposer = useWorkspaceStore((s) => s.focusComposer);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const setAppSettingsOpen = useWorkspaceStore((s) => s.setAppSettingsOpen);
  const setActiveSpace = useWorkspaceStore((s) => s.setActiveSpace);
  const setView = useWorkspaceStore((s) => s.setView);
  const jumpToElement = useWorkspaceStore((s) => s.jumpToElement);
  const openTaskSheet = useWorkspaceStore((s) => s.openTaskSheet);
  const abortStreaming = useWorkspaceStore((s) => s.abortStreaming);
  const connectionAttempt = useWorkspaceStore((s) => s.coreReconnectNonce);
  const requestCoreReconnect = useWorkspaceStore((s) => s.requestCoreReconnect);
  const [syncFailed, setSyncFailed] = useState(false);
  const [resizingRight, setResizingRight] = useState(false);
  // Keep already-loaded workspace visible on subsequent Core disconnects so users never lose reading/draft context
  const workspaceReady =
    !isDesktop || hasHydratedOnce || (coreStatus === "connected" && coreSynced);
  const showDisconnectedBanner =
    isDesktop && hasHydratedOnce && (coreStatus !== "connected" || !coreSynced);
  const lastSyncClock = lastCoreSyncAt
    ? new Date(lastCoreSyncAt).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : null;

  useEffect(() => {
    const gauge = document.createElement("span");
    gauge.className = "pointer-events-none fixed invisible size-4";
    document.body.append(gauge);
    const resize = () => {
      const compactLayout = window.innerWidth < gauge.getBoundingClientRect().width * 48;
      if (compactLayout !== useWorkspaceStore.getState().compactLayout)
        useWorkspaceStore.setState({ compactLayout, statusOpen: false });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(gauge);
    window.addEventListener("resize", resize);
    resize();
    return () => {
      gauge.remove();
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  // Follow OS prefers-color-scheme when themeMode === "system"
  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    syncSystemTheme(media.matches);
    const onChange = (event: MediaQueryListEvent) => {
      syncSystemTheme(event.matches);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [syncSystemTheme]);

  // Jump to relevant space/card when user clicks a native desktop notification
  useEffect(() => {
    if (!window.lila?.onNotificationClick) return;
    return window.lila.onNotificationClick((payload) => {
      useWorkspaceStore.setState({ activeDialog: null, sheetOpen: false, statusOpen: false });
      if (payload.targetElementId) {
        jumpToElement(payload.targetElementId, {
          spaceId: payload.spaceId,
          clearTopic: true,
        });
        return;
      }
      if (payload.spaceId) {
        setActiveSpace(payload.spaceId);
      }
      if (payload.view === "feed" || payload.view === "chat") {
        setView(payload.view);
      }
      if (payload.taskId) useWorkspaceStore.getState().openTaskSheet(payload.taskId);
      if (payload.eventId) useWorkspaceStore.setState({ eventTargetId: payload.eventId });
    });
  }, [jumpToElement, setActiveSpace, setView]);

  // Sync with local Electron Core daemon when running inside Electron
  useEffect(() => {
    if (!window.lila) return;
    let active = true;
    setSyncFailed(false);

    const unsubscribeStatus = coreClient.onStatusChange((status) => {
      if (!active) return;
      setCoreStatus(status);
      setSyncFailed(false);
      if (status === "connected") {
        void bootstrapFromCore().then((synced) => {
          if (active && coreClient.getStatus() === "connected") setSyncFailed(!synced);
        });
      }
    });

    const unsubscribeEvents = coreClient.onEvent((event) => {
      if (!active) return;
      handleCoreEvent(event);
    });

    async function init() {
      setCoreStatus("connecting");
      try {
        const info = await window.lila?.getCoreConnectionInfo();
        if (!active) return;
        if (!info?.token) {
          setCoreStatus("standalone");
          return;
        }
        setCoreUrl(info.wsUrl);
        coreClient.connect(info.wsUrl, info.token);
      } catch {
        if (active) setCoreStatus("standalone");
      }
    }

    void init();

    return () => {
      active = false;
      unsubscribeStatus();
      unsubscribeEvents();
      coreClient.disconnect();
    };
  }, [bootstrapFromCore, connectionAttempt, handleCoreEvent, setCoreStatus, setCoreUrl]);

  // Global desktop shortcuts: ⌘K search, ⌘, settings, ⌘B left rail, ⌘1~9 spaces, Esc abort
  useEffect(() => {
    if (!workspaceReady) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveDialog("cmd");
        return;
      }
      if (mod && e.key === ",") {
        e.preventDefault();
        const state = useWorkspaceStore.getState();
        if (state.appSettingsOpen) {
          setAppSettingsOpen(false);
        } else {
          openAppSettings();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleLeft();
        return;
      }
      if (mod && e.key === "\\") {
        const state = useWorkspaceStore.getState();
        if (!state.appSettingsOpen && state.view === "chat") {
          e.preventDefault();
          toggleRight();
        }
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        focusComposer();
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setActiveDialog("new-space");
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) {
        const index = Number(e.key) - 1;
        const target = useWorkspaceStore.getState().spaces[index];
        if (target) {
          e.preventDefault();
          setAppSettingsOpen(false);
          setActiveSpace(target.id);
        }
        return;
      }
      if (e.key === "Escape") {
        const state = useWorkspaceStore.getState();
        if (state.activeDialog || state.sheetOpen) return;
        if (document.querySelector(
          '[role="dialog"]:not([data-slot="toast"]), [role="alertdialog"], [role="menu"], [role="listbox"]',
        )) return;
        if (state.appSettingsOpen) {
          e.preventDefault();
          setAppSettingsOpen(false);
          return;
        }
        if (state.view !== "chat") return;
        const activeSpace = state.spaces.find((s) => s.id === state.activeSpaceId);
        const isStreaming = activeSpace?.messages.some(
          (m) => m.kind === "lead" && m.streaming,
        );
        if (isStreaming) {
          e.preventDefault();
          abortStreaming();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    abortStreaming,
    focusComposer,
    openAppSettings,
    setActiveDialog,
    setActiveSpace,
    setAppSettingsOpen,
    toggleLeft,
    toggleRight,
    workspaceReady,
  ]);

  const isSubview = view !== "chat";
  const pendingInSpace = activeSpace.pendingItems.filter(
    (p) => p.status === "pending",
  );
  const runningBotsInSpace = activeSpace.bots.filter(
    (b) => Boolean(b.taskTitle) && b.busy,
  );

  if (!workspaceReady) {
    const unavailable = syncFailed || coreStatus === "standalone";
    const reconnecting = coreStatus === "reconnecting";
    return (
      <div className="lila-shell flex h-screen w-screen flex-col p-1.5 text-foreground">
        <header className="app-drag h-9 shrink-0" />
        <main className="lila-pane flex min-h-0 flex-1 items-center justify-center bg-background">
          <Empty>
            <EmptyHeader>
              <EmptyTitle className="flex items-center gap-2">
                {!unavailable && <Spinner />}
                {syncFailed
                  ? "无法同步空间"
                  : unavailable
                    ? "无法连接本地服务"
                    : reconnecting
                      ? "正在重新连接本地服务"
                      : "正在载入你的空间"}
              </EmptyTitle>
              <EmptyDescription role="status">
                {syncFailed
                  ? "本地服务已连接，空间同步失败。请重试。"
                  : unavailable
                    ? "连接恢复后即可继续对话与管理空间。"
                    : reconnecting
                      ? "本地服务已断开，正在自动重试。"
                      : "正在连接本地服务并同步空间。"}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                size="sm"
                onClick={requestCoreReconnect}
              >
                重试连接
              </Button>
            </EmptyContent>
          </Empty>
        </main>
      </div>
    );
  }

  return (
    <div className="lila-shell flex h-screen w-screen flex-col overflow-hidden text-foreground">
      <TopTitlebar />

      {offlinePreview && (
        <div
          role="status"
          data-connection-banner=""
          className="mx-2 mb-1 text-sm text-warning-foreground"
        >
          离线预览 · 可继续编辑草稿，移除地址中的 scene 参数即可恢复预览
        </div>
      )}
      {showDisconnectedBanner && (
        <div
          role="status"
          data-connection-banner=""
          className="mx-1.5 mb-1.5 flex shrink-0 items-center justify-between gap-3 rounded-xl bg-warning/10 px-3.5 py-1.5 text-xs text-warning-foreground ring-1 ring-warning/25"
        >
          <span className="flex min-w-0 items-center gap-2">
            {coreStatus === "reconnecting" || coreStatus === "connecting" ? (
              <Spinner className="size-3.5 shrink-0" />
            ) : (
              <StatusDot tone="warning" />
            )}
            <span className="truncate">
              {coreStatus === "reconnecting"
                ? "本地服务已断开，正在重连…"
                : coreStatus === "connecting"
                  ? "正在连接本地服务…"
                  : coreStatus === "connected"
                    ? syncFailed
                      ? "空间同步失败，请重试"
                      : "正在同步空间…"
                    : "本地服务未连接"}
              {lastSyncClock ? `（${lastSyncClock}）` : ""}
              {" · 草稿已保留"}
            </span>
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 shrink-0 rounded-md px-2 text-xs"
            onClick={requestCoreReconnect}
          >
            重试连接
          </Button>
        </div>
      )}

      {appSettingsOpen ? (
        <AppSettingsView />
      ) : (
        <div
          className={cn(
            "lila-panes-grid min-h-0 flex-1 px-1.5 pb-1.5",
            leftClosed && "left-closed",
            rightClosed && "right-closed",
            isSubview && "subview",
            resizingRight && "resizing",
          )}
        >
          <LeftNav />

          <main className="lila-pane flex min-h-0 min-w-0 flex-col overflow-hidden">
            {isSubview && (pendingInSpace.length > 0 || runningBotsInSpace.length > 0) && (
              pendingInSpace.length === 1 && runningBotsInSpace.length === 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    jumpToElement(`card-${pendingInSpace[0]!.id}`, {
                      clearTopic: true,
                    })
                  }
                  className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-warning/10 px-5 py-2 text-left text-xs text-warning-foreground transition-colors hover:bg-warning/15"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <StatusDot tone="warning" pulse />
                    <span className="shrink-0 font-medium">
                      有 1 项待你拍板
                    </span>
                    <span className="truncate opacity-85">
                      {pendingInSpace[0]!.shortTitle}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-0.5 font-medium">
                    <span>前往处理</span>
                    <ChevronRightIcon className="size-3.5" />
                  </span>
                </button>
              ) : (
                <Popover>
                  <PopoverTrigger
                    render={
                      <button
                        type="button"
                        className={cn(
                          "flex shrink-0 items-center justify-between gap-2 border-b border-border px-5 py-2 text-left text-xs transition-colors",
                          pendingInSpace.length > 0
                            ? "bg-warning/10 text-warning-foreground hover:bg-warning/15"
                            : "bg-info/10 text-info-foreground hover:bg-info/15",
                        )}
                      />
                    }
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <StatusDot
                        tone={pendingInSpace.length > 0 ? "warning" : "info"}
                        pulse
                      />
                      {pendingInSpace.length > 0 ? (
                        <>
                          <span className="shrink-0 font-medium">
                            有 {pendingInSpace.length} 项待你拍板
                          </span>
                          <span className="truncate opacity-85">
                            {pendingInSpace[0]!.shortTitle}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="shrink-0 font-medium">
                            {runningBotsInSpace.length} 项后台任务进行中
                          </span>
                          <span className="truncate opacity-85">
                            {runningBotsInSpace[0]!.name} · {runningBotsInSpace[0]!.taskTitle}
                          </span>
                        </>
                      )}
                      {pendingInSpace.length > 0 && runningBotsInSpace.length > 0 && (
                        <span className="shrink-0 rounded bg-background/70 px-1.5 py-0.5 text-xs text-foreground">
                          另有 {runningBotsInSpace.length} 项任务运行中
                        </span>
                      )}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 font-medium">
                      <span>展开处理</span>
                      <ChevronDownIcon className="size-3.5" />
                    </span>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-80 p-2">
                    <div className="flex flex-col gap-2">
                      {pendingInSpace.length > 0 && (
                        <div className="flex flex-col gap-0.5">
                          <div className="px-2 py-1 text-xs font-semibold text-muted-foreground">
                            待我拍板 ({pendingInSpace.length})
                          </div>
                          {pendingInSpace.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() =>
                                jumpToElement(`card-${item.id}`, {
                                  clearTopic: true,
                                })
                              }
                              className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                            >
                              <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground">
                                <ChannelGlyph icon={item.icon} />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium text-foreground">
                                  {item.shortTitle}
                                </span>
                                <span className="block truncate text-muted-foreground">
                                  {item.shortMeta}
                                </span>
                              </span>
                              <StatusDot
                                tone={item.kind === "command" ? "destructive" : "warning"}
                                className="mt-1.5 shrink-0"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                      {runningBotsInSpace.length > 0 && (
                        <div className="flex flex-col gap-0.5">
                          <div className="px-2 py-1 text-xs font-semibold text-muted-foreground">
                            后台任务 ({runningBotsInSpace.length})
                          </div>
                          {runningBotsInSpace.map((bot) => (
                            <button
                              key={bot.id}
                              type="button"
                              onClick={() => openTaskSheet(bot.taskId)}
                              className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium text-foreground">
                                  {bot.name} · {bot.taskTitle}
                                </span>
                                {bot.taskDesc && (
                                  <span className="block truncate text-muted-foreground">
                                    {bot.taskDesc}
                                  </span>
                                )}
                              </span>
                              <StatusDot tone={bot.tone} className="shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </PopoverContent>
                </Popover>
              )
            )}
            {view === "chat" && <ChatView key={activeSpace.id} />}
            {view === "feed" && <FeedView key={activeSpace.id} />}
            {view === "memories" && <MemoriesView key={activeSpace.id} />}
            {view === "scopes" && <ScopesView key={activeSpace.id} />}
            {view === "space-settings" && <SpaceSettingsView key={activeSpace.id} />}
          </main>

          {compact ? (
            <Sheet
              open={!isSubview && !rightClosed}
              onOpenChange={(statusOpen) => useWorkspaceStore.setState({ statusOpen })}
            >
              <SheetContent className="w-full">
                <SheetHeader>
                  <SheetTitle>空间状态</SheetTitle>
                  <SheetDescription>{activeSpace.name}</SheetDescription>
                </SheetHeader>
                <RightPane key={activeSpace.id} embedded />
              </SheetContent>
            </Sheet>
          ) : (
            <RightPane key={activeSpace.id} onResizingChange={setResizingRight} />
          )}
        </div>
      )}

      <TaskTraceSheet />
      <SourceMessageDialog />
      <WorkspaceDialogs />
    </div>
  );
}
