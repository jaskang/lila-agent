import type { ServerFrame } from "@lila/protocol";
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
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";

export function App() {
  const view = useWorkspaceStore((s) => s.view);
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setCoreStatus = useWorkspaceStore((s) => s.setCoreStatus);

  // Sync with local Electron Core daemon when running inside Electron
  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;

    async function connect() {
      const info = await window.lila?.getCoreConnectionInfo();
      if (!active || !info?.token) {
        setCoreStatus("standalone");
        return;
      }

      setCoreStatus("connecting");
      ws = new WebSocket(info.wsUrl, [`lila.${info.token}`]);
      ws.onopen = () => {
        if (!active) return;
        setCoreStatus("connected");
        ws?.send(JSON.stringify({ reqId: "init-spaces", type: "space.list" }));
      };
      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const frame = JSON.parse(String(event.data)) as ServerFrame;
          if (frame.kind === "event" && frame.type === "core.hello") {
            setCoreStatus("connected");
          }
        } catch {
          // Ignore malformed frames
        }
      };
      ws.onclose = () => {
        if (active) setCoreStatus("standalone");
      };
    }

    void connect();
    return () => {
      active = false;
      ws?.close();
    };
  }, [setCoreStatus]);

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
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-sidebar text-foreground">
      <TopTitlebar />

      <div
        className={cn(
          "lila-panes-grid min-h-0 flex-1 px-[7px] pb-[7px]",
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
