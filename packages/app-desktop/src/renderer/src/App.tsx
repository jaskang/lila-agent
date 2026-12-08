import { useEffect } from "react";
import { ChatView } from "@/components/chat/chat-view";
import { LeftNav } from "@/components/layout/left-nav";
import { RightPane } from "@/components/layout/right-pane";
import { TopTitlebar } from "@/components/layout/top-titlebar";
import { TaskTraceSheet } from "@/components/overlays/task-trace-sheet";
import { WorkspaceDialogs } from "@/components/overlays/workspace-dialogs";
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
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setCoreStatus = useWorkspaceStore((s) => s.setCoreStatus);
  const setCoreUrl = useWorkspaceStore((s) => s.setCoreUrl);
  const bootstrapFromCore = useWorkspaceStore((s) => s.bootstrapFromCore);
  const handleCoreEvent = useWorkspaceStore((s) => s.handleCoreEvent);

  // Sync with local Electron Core daemon when running inside Electron
  useEffect(() => {
    let active = true;

    const unsubscribeStatus = coreClient.onStatusChange((status) => {
      if (!active) return;
      setCoreStatus(status);
      if (status === "connected") {
        void bootstrapFromCore();
      }
    });

    const unsubscribeEvents = coreClient.onEvent((event) => {
      if (!active) return;
      handleCoreEvent(event);
    });

    async function init() {
      const info = await window.lila?.getCoreConnectionInfo();
      if (!active || !info?.token) {
        setCoreStatus("standalone");
        return;
      }
      setCoreUrl(info.wsUrl);
      coreClient.connect(info.wsUrl, info.token);
    }

    void init();

    return () => {
      active = false;
      unsubscribeStatus();
      unsubscribeEvents();
      coreClient.disconnect();
    };
  }, [bootstrapFromCore, handleCoreEvent, setCoreStatus, setCoreUrl]);

  // Global ⌘K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveDialog("cmd");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setActiveDialog]);

  const isSubview = view !== "chat";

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
