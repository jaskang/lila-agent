import { contextBridge, ipcRenderer } from "electron";

export interface CoreConnectionInfo {
  wsUrl: string;
  token: string | null;
}

const lilaBridge = {
  getCoreConnectionInfo(): Promise<CoreConnectionInfo> {
    return ipcRenderer.invoke("core:get-connection-info");
  },
};

contextBridge.exposeInMainWorld("lila", lilaBridge);
