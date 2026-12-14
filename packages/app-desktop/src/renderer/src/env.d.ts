/// <reference types="vite/client" />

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

declare global {
  interface Window {
    lila?: {
      getCoreConnectionInfo: () => Promise<CoreConnectionInfo>;
      pickDirectory?: () => Promise<string | null>;
      setThemeSource?: (theme: "system" | "light" | "dark") => void;
      openExternal?: (url: string) => Promise<boolean>;
      setBadgeCount?: (count: number) => void;
      showNotification?: (payload: DesktopNotificationPayload) => void;
      onNotificationClick?: (
        listener: (payload: DesktopNotificationClickPayload) => void,
      ) => () => void;
    };
  }
}
