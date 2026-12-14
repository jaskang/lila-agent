import { contextBridge, ipcRenderer } from "electron";

export interface CoreConnectionInfo {
  wsUrl: string;
  token: string | null;
}

export interface DesktopNotificationPayload {
  title: string;
  body: string;
  spaceId?: string;
  targetElementId?: string;
  taskId?: string;
  eventId?: string;
  view?: string;
  force?: boolean;
}

export interface DesktopNotificationClickPayload {
  spaceId?: string;
  targetElementId?: string;
  taskId?: string;
  eventId?: string;
  view?: string;
}

const lilaBridge = {
  getCoreConnectionInfo(): Promise<CoreConnectionInfo> {
    return ipcRenderer.invoke("core:get-connection-info");
  },
  pickDirectory(): Promise<string | null> {
    return ipcRenderer.invoke("dialog:pick-directory");
  },
  setThemeSource(theme: "system" | "light" | "dark"): void {
    ipcRenderer.send("theme:set-source", theme);
  },
  openExternal(url: string): Promise<boolean> {
    return ipcRenderer.invoke("shell:open-external", url);
  },
  setBadgeCount(count: number): void {
    ipcRenderer.send("app:set-badge", count);
  },
  showNotification(payload: DesktopNotificationPayload): void {
    ipcRenderer.send("notify:show", payload);
  },
  onNotificationClick(
    listener: (payload: DesktopNotificationClickPayload) => void,
  ): () => void {
    const wrapped = (
      _event: Electron.IpcRendererEvent,
      payload: DesktopNotificationClickPayload,
    ) => {
      listener(payload);
    };
    ipcRenderer.on("notify:clicked", wrapped);
    return () => {
      ipcRenderer.removeListener("notify:clicked", wrapped);
    };
  },
};

contextBridge.exposeInMainWorld("lila", lilaBridge);
