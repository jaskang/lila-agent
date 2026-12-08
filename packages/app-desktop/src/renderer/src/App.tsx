import { useEffect, useState } from "react";
import { ChatView } from "@/components/chat/chat-view";
import { LeftNav } from "@/components/layout/left-nav";
import { RightPane } from "@/components/layout/right-pane";
import { TopTitlebar } from "@/components/layout/top-titlebar";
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
import { useWorkspaceStore } from "@/store/workspace-store";

export function App() {
  const view = useWorkspaceStore((s) => s.view);
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
  const isDesktop = window.lila !== undefined;
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const coreSynced = useWorkspaceStore((s) => s.coreSynced);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setCoreStatus = useWorkspaceStore((s) => s.setCoreStatus);
  const setCoreUrl = useWorkspaceStore((s) => s.setCoreUrl);
  const bootstrapFromCore = useWorkspaceStore((s) => s.bootstrapFromCore);
  const handleCoreEvent = useWorkspaceStore((s) => s.handleCoreEvent);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [syncFailed, setSyncFailed] = useState(false);
  const workspaceReady = !isDesktop || (coreStatus === "connected" && coreSynced);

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

  // Global ⌘K shortcut
  useEffect(() => {
    if (!workspaceReady) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isComposing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveDialog("cmd");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setActiveDialog, workspaceReady]);

  const isSubview = view !== "chat";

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
                    ? "无法连接本地 Core"
                    : reconnecting
                      ? "正在重新连接 Core"
                      : "正在载入你的空间"}
              </EmptyTitle>
              <EmptyDescription role="status">
                {syncFailed
                  ? "Core 已连接，但空间同步失败。请重试。"
                  : unavailable
                    ? "连接恢复后即可继续对话与管理空间。"
                    : reconnecting
                      ? "Core 连接已断开，正在自动重试。"
                      : "正在连接 Core 并同步空间。"}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConnectionAttempt((attempt) => attempt + 1)}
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

      <div
        className={cn(
          "lila-panes-grid min-h-0 flex-1 px-1.5 pb-1.5",
          leftClosed && "left-closed",
          isSubview && "subview",
        )}
      >
        <LeftNav />

        <main className="lila-pane flex min-h-0 min-w-0 flex-col overflow-hidden">
          {view === "chat" && <ChatView />}
          {view === "feed" && <FeedView />}
          {view === "memories" && <MemoriesView />}
          {view === "scopes" && <ScopesView />}
          {view === "space-settings" && <SpaceSettingsView />}
          {view === "app-settings" && <AppSettingsView />}
        </main>

        <RightPane />
      </div>

      <TaskTraceSheet />
      <WorkspaceDialogs />
    </div>
  );
}
