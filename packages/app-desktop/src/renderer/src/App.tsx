import type { Group, ServerFrame } from "@lila/protocol";
import { useEffect, useState } from "react";

type ConnectionState = "connecting" | "connected" | "disconnected";

export function App() {
  const [state, setState] = useState<ConnectionState>("connecting");
  const [groups, setGroups] = useState<Group[]>([]);
  const [connectorCount, setConnectorCount] = useState(0);

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;

    async function connect() {
      const info = await window.lila?.getCoreConnectionInfo();
      if (!active || !info?.token) {
        setState("disconnected");
        return;
      }

      ws = new WebSocket(info.wsUrl, [`lila.${info.token}`]);
      ws.onopen = () => {
        if (!active) return;
        setState("connected");
        ws?.send(JSON.stringify({ reqId: "init-groups", type: "group.list" }));
      };
      ws.onmessage = (event) => {
        if (!active) return;
        const frame = JSON.parse(String(event.data)) as ServerFrame;
        if (frame.kind === "event" && frame.type === "core.hello") {
          setConnectorCount(frame.connectors.length);
        } else if (frame.kind === "response" && frame.reqId === "init-groups" && frame.ok) {
          const data = frame.data as { groups: Group[] };
          setGroups(data.groups);
        }
      };
      ws.onclose = () => {
        if (active) setState("disconnected");
      };
    }

    void connect();
    return () => {
      active = false;
      ws?.close();
    };
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center p-8">
      <section className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-semibold tracking-tight">Lila v2 底座已就绪</h1>
          <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
            {state === "connected"
              ? "Core 已连接"
              : state === "connecting"
                ? "连接中…"
                : "未连接 Core"}
          </span>
        </div>
        <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
          M0 工程骨架已搭建完成。待高保真 UI 原型评审定稿后，将基于 shadcn/ui
          落地完整三栏工作群界面。
        </p>
        <div className="mt-4 space-y-2 border-t border-neutral-100 pt-4 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
          <div>已加载工作群：{groups.map((g) => g.name).join("、") || "等待连接"}</div>
          <div>已注册连接器槽位：{connectorCount}</div>
        </div>
      </section>
    </main>
  );
}
