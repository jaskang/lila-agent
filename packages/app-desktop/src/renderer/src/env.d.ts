/// <reference types="vite/client" />

export interface CoreConnectionInfo {
  wsUrl: string;
  token: string | null;
}

declare global {
  interface Window {
    lila?: {
      getCoreConnectionInfo: () => Promise<CoreConnectionInfo>;
      setThemeSource?: (theme: "light" | "dark") => void;
    };
  }
}
