import { join } from "node:path";
import { mkdirSync } from "node:fs";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
} from "electron";
import { ensureCoreRunning } from "./core-daemon";

const devProfile = process.env.LILA_DEV_PROFILE;
if (devProfile) {
  mkdirSync(devProfile, { recursive: true });
  app.setPath("userData", devProfile);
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
    title: devProfile ? "Lila Dev" : "Lila",
    titleBarStyle: isMac ? "hiddenInset" : "default",
    ...(isMac ? { trafficLightPosition: { x: 16, y: 14 } } : {}),
    webPreferences: {
      preload: join(import.meta.dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (devProfile) {
    win.on("page-title-updated", (event) => event.preventDefault());
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (
      url.startsWith("https://") ||
      url.startsWith("http://") ||
      url.startsWith("mailto:")
    ) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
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
    // Warm up / reuse detached persistent Core daemon on app start
    void ensureCoreRunning().catch(() => {});

    ipcMain.handle("core:get-connection-info", () => ensureCoreRunning());
    ipcMain.handle("dialog:pick-directory", async () => {
      const targetWindow = BrowserWindow.getFocusedWindow() ?? mainWindow;
      const result = targetWindow
        ? await dialog.showOpenDialog(targetWindow, {
            title: "选择要绑定到当前空间的本地工作区目录",
            properties: ["openDirectory", "createDirectory"],
          })
        : await dialog.showOpenDialog({
            title: "选择要绑定到当前空间的本地工作区目录",
            properties: ["openDirectory", "createDirectory"],
          });
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0] ?? null;
    });
    ipcMain.on("theme:set-source", (_event, theme: unknown) => {
      if (theme === "light" || theme === "dark") {
        nativeTheme.themeSource = theme;
      }
    });
    ipcMain.handle("shell:open-external", async (_event, url: unknown) => {
      if (
        typeof url === "string" &&
        (url.startsWith("https://") || url.startsWith("http://"))
      ) {
        await shell.openExternal(url);
        return true;
      }
      return false;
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
