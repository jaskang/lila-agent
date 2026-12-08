import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, ipcMain, nativeTheme } from "electron";

const CORE_PORT = Number(process.env.LILA_CORE_PORT ?? 47890);

function resolveTokenPath(): string {
  const dataDir =
    process.env.LILA_DATA_DIR ??
    (process.platform === "darwin"
      ? join(homedir(), "Library", "Application Support", "Lila")
      : process.platform === "win32"
        ? join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Lila")
        : join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "lila"));
  return join(dataDir, "core-token");
}

function readCoreConnectionInfo(): { wsUrl: string; token: string | null } {
  const tokenPath = resolveTokenPath();
  const token = existsSync(tokenPath) ? readFileSync(tokenPath, "utf8").trim() : null;
  return {
    wsUrl: `ws://127.0.0.1:${CORE_PORT}`,
    token,
  };
}

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;

function createMainWindow(): BrowserWindow {
  const isMac = process.platform === "darwin";

  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: "Lila",
    titleBarStyle: isMac ? "hiddenInset" : "default",
    ...(isMac ? { trafficLightPosition: { x: 16, y: 14 } } : {}),
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.on("close", (event) => {
    if (process.platform === "darwin" && !isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(join(import.meta.dirname, "../renderer/index.html"));
  }

  return win;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on("before-quit", () => {
    isQuitting = true;
  });

  void app.whenReady().then(() => {
    nativeTheme.themeSource = "light";
    ipcMain.handle("core:get-connection-info", () => readCoreConnectionInfo());
    ipcMain.on("theme:set-source", (_event, theme: unknown) => {
      if (theme === "light" || theme === "dark") {
        nativeTheme.themeSource = theme;
      }
    });
    mainWindow = createMainWindow();

    app.on("activate", () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        mainWindow = createMainWindow();
      } else {
        mainWindow.show();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
