/// <reference types="vite/client" />

export interface CoreConnectionInfo {
  wsUrl: string;
  token: string | null;
}

declare global {
  interface Window {
    lila?: {
      getCoreConnectionInfo: () => Promise<CoreConnectionInfo>;
      pickDirectory?: () => Promise<string | null>;
      setThemeSource?: (theme: "light" | "dark") => void;
      openExternal?: (url: string) => Promise<boolean>;
    };
  }
}
