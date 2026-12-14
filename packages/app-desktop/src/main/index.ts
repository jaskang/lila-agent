import { join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  screen,
  shell,
  Tray,
} from "electron";
import { ensureCoreRunning } from "./core-daemon";

const devProfile = process.env.LILA_DEV_PROFILE;
if (devProfile) {
  mkdirSync(devProfile, { recursive: true });
  app.setPath("userData", devProfile);
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let currentBadgeCount = 0;

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function updateTrayMenu(): void {
  if (!tray) return;
  const statusLabel =
    currentBadgeCount > 0
      ? `Core 运行中 · ${currentBadgeCount} 项待我拍板`
      : "Core 运行中 · 暂无待拍板";
  tray.setToolTip(
    currentBadgeCount > 0 ? `Lila（${currentBadgeCount} 项待拍板）` : "Lila",
  );
  if (process.platform === "darwin") {
    tray.setTitle(currentBadgeCount > 0 ? ` ${currentBadgeCount}` : "");
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: statusLabel, enabled: false },
      { type: "separator" },
      { label: "打开 Lila", click: () => showMainWindow() },
      { type: "separator" },
      {
        label: "退出 Lila",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function createTray(): void {
  try {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">' +
      '<rect x="2" y="2" width="12" height="12" rx="3.5" fill="none" stroke="black" stroke-width="1.6"/>' +
      '<path d="M6.2 5v5.6h3.8" fill="none" stroke="black" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      "</svg>";
    const icon = nativeImage.createFromDataURL(
      `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
    );
    if (process.platform === "darwin") {
      icon.setTemplateImage(true);
    }
    tray = new Tray(icon);
    tray.on("click", () => {
      if (process.platform !== "darwin") {
        showMainWindow();
      }
    });
    updateTrayMenu();
  } catch {
    tray = null;
  }
}

interface WindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

const DEFAULT_WINDOW_STATE: WindowState = { width: 1320, height: 860 };

function getWindowStatePath(): string {
  return join(app.getPath("userData"), "window-state.json");
}

function loadWindowState(): WindowState {
  try {
    const raw = readFileSync(getWindowStatePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<WindowState>;
    const width =
      typeof parsed.width === "number" && parsed.width >= 960
        ? Math.round(parsed.width)
        : DEFAULT_WINDOW_STATE.width;
    const height =
      typeof parsed.height === "number" && parsed.height >= 640
        ? Math.round(parsed.height)
        : DEFAULT_WINDOW_STATE.height;
    const state: WindowState = {
      width,
      height,
      isMaximized: Boolean(parsed.isMaximized),
    };
    if (typeof parsed.x === "number" && typeof parsed.y === "number") {
      const visibleOnAnyDisplay = screen.getAllDisplays().some((display) => {
        const area = display.workArea;
        return (
          parsed.x! + width > area.x + 80 &&
          parsed.x! < area.x + area.width - 80 &&
          parsed.y! + height > area.y + 80 &&
          parsed.y! < area.y + area.height - 80
        );
      });
      if (visibleOnAnyDisplay) {
        state.x = Math.round(parsed.x);
        state.y = Math.round(parsed.y);
      }
    }
    return state;
  } catch {
    return DEFAULT_WINDOW_STATE;
  }
}

function saveWindowState(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    const payload: WindowState = {
      width: Math.max(960, bounds.width),
      height: Math.max(640, bounds.height),
      x: bounds.x,
      y: bounds.y,
      isMaximized,
    };
    writeFileSync(getWindowStatePath(), JSON.stringify(payload), "utf8");
  } catch {
    // Ignore filesystem errors when persisting window geometry
  }
}

function createMainWindow(): BrowserWindow {
  const isMac = process.platform === "darwin";
  const saved = loadWindowState();

  const win = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    ...(saved.x !== undefined && saved.y !== undefined
      ? { x: saved.x, y: saved.y }
      : {}),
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

  if (saved.isMaximized) {
    win.maximize();
  }

  let saveBoundsTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleSaveBounds = () => {
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    saveBoundsTimer = setTimeout(() => saveWindowState(win), 250);
  };
  win.on("resize", scheduleSaveBounds);
  win.on("move", scheduleSaveBounds);
  win.on("maximize", scheduleSaveBounds);
  win.on("unmaximize", scheduleSaveBounds);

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
    saveWindowState(win);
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
    nativeTheme.themeSource = "system";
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
      if (theme === "system" || theme === "light" || theme === "dark") {
        nativeTheme.themeSource = theme;
      }
    });
    ipcMain.on("app:set-badge", (_event, rawCount: unknown) => {
      const count =
        typeof rawCount === "number" && Number.isFinite(rawCount)
          ? Math.max(0, Math.floor(rawCount))
          : 0;
      currentBadgeCount = count;
      if (process.platform === "darwin") {
        app.dock?.setBadge(count > 0 ? String(count) : "");
      } else {
        app.setBadgeCount(count);
      }
      updateTrayMenu();
    });
    ipcMain.on("notify:show", (_event, rawPayload: unknown) => {
      if (!Notification.isSupported() || !rawPayload || typeof rawPayload !== "object") {
        return;
      }
      const payload = rawPayload as {
        title?: unknown;
        body?: unknown;
        spaceId?: unknown;
        targetElementId?: unknown;
        taskId?: unknown;
        eventId?: unknown;
        view?: unknown;
        force?: unknown;
      };
      const title = typeof payload.title === "string" ? payload.title.trim() : "";
      const body = typeof payload.body === "string" ? payload.body.trim() : "";
      if (!title) return;

      const isFocused = Boolean(
        mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused(),
      );
      if (isFocused && payload.force !== true) {
        return;
      }

      const notification = new Notification({ title, body });
      notification.on("click", () => {
        showMainWindow();
        mainWindow?.webContents.send("notify:clicked", {
          spaceId: typeof payload.spaceId === "string" ? payload.spaceId : undefined,
          taskId: typeof payload.taskId === "string" ? payload.taskId : undefined,
          eventId: typeof payload.eventId === "string" ? payload.eventId : undefined,
          targetElementId:
            typeof payload.targetElementId === "string"
              ? payload.targetElementId
              : undefined,
          view: typeof payload.view === "string" ? payload.view : undefined,
        });
      });
      notification.show();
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
    createTray();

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
