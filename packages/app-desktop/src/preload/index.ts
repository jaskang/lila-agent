import { contextBridge, ipcRenderer } from "electron";

export interface CoreConnectionInfo {
  wsUrl: string;
  token: string | null;
}

const lilaBridge = {
  getCoreConnectionInfo(): Promise<CoreConnectionInfo> {
    return ipcRenderer.invoke("core:get-connection-info");
  },
  pickDirectory(): Promise<string | null> {
    return ipcRenderer.invoke("dialog:pick-directory");
  },
  setThemeSource(theme: "light" | "dark"): void {
    ipcRenderer.send("theme:set-source", theme);
  },
  openExternal(url: string): Promise<boolean> {
    return ipcRenderer.invoke("shell:open-external", url);
  },
};

contextBridge.exposeInMainWorld("lila", lilaBridge);
