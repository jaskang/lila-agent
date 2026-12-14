import { selectRightClosed } from "@/store/workspace-store";
import { useState, useLayoutEffect, useRef } from "react";
import {
  ArchiveIcon,
  CheckIcon,
  LayoutGridIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SunIcon,
  UserIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import {
  type ThemeMode,
  type WorkspaceSpace,
  useWorkspaceStore,
} from "@/store/workspace-store";

export function TopTitlebar() {
  const spaces = useWorkspaceStore((s) => s.spaces);
  const activeSpaceId = useWorkspaceStore((s) => s.activeSpaceId);
  const view = useWorkspaceStore((s) => s.view);
  const appSettingsOpen = useWorkspaceStore((s) => s.appSettingsOpen);
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
  const rightClosed = useWorkspaceStore(selectRightClosed);
  const themeMode = useWorkspaceStore((s) => s.themeMode);
  const dark = useWorkspaceStore((s) => s.dark);
  const setActiveSpace = useWorkspaceStore((s) => s.setActiveSpace);
  const toggleLeft = useWorkspaceStore((s) => s.toggleLeft);
  const toggleRight = useWorkspaceStore((s) => s.toggleRight);
  const setThemeMode = useWorkspaceStore((s) => s.setThemeMode);
  const openSpaceSettings = useWorkspaceStore((s) => s.openSpaceSettings);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const setAppSettingsOpen = useWorkspaceStore((s) => s.setAppSettingsOpen);
  const archiveSpace = useWorkspaceStore((s) => s.archiveSpace);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);

  const [confirmArchive, setConfirmArchive] = useState<WorkspaceSpace | null>(null);

  const isElectronMac =
    typeof navigator !== "undefined" &&
    navigator.userAgent.includes("Electron") &&
    navigator.userAgent.includes("Mac");

  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    const reveal = () =>
      el
        .querySelector("[aria-current]")
        ?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "instant" });
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeSpaceId, appSettingsOpen, spaces.length]);
  const themeOptions: Array<{
    mode: ThemeMode;
    label: string;
    icon: typeof SunIcon;
  }> = [
    { mode: "system", label: "跟随系统", icon: MonitorIcon },
    { mode: "light", label: "浅色", icon: SunIcon },
    { mode: "dark", label: "深色", icon: MoonIcon },
  ];

  const themeTooltip =
    themeMode === "system"
      ? `外观：跟随系统（当前${dark ? "深色" : "浅色"}）`
      : themeMode === "dark"
        ? "外观：深色"
        : "外观：浅色";

  return (
    <>
      <header className="app-drag flex h-[42px] shrink-0 items-center gap-1.5 pr-3 pl-1.5 select-none">
        {/* Left slot aligns with 188px left pane on desktop so Space Tabs sit flush with center pane */}
        <div
          className={cn(
            "lila-left-slot flex shrink-0 items-center justify-start pl-1",
            leftClosed && "left-closed",
            isElectronMac && "pl-[76px]",
          )}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className={cn(
                    "app-no-drag size-7 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    !leftClosed && "text-foreground",
                  )}
                  onClick={toggleLeft}
                  aria-controls="workspace-navigation"
                  aria-expanded={!leftClosed}
                  aria-label={leftClosed ? "展开左侧导航栏" : "收起左侧导航栏"}
                />
              }
            >
              <PanelLeftIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>{leftClosed ? "展开左侧栏" : "收起左侧栏"}</span>
              <Kbd>{SHORTCUTS.toggleLeft()}</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>

        {/* Space Tabs aligned flush with center main pane */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <div
            ref={strip}
            className={cn(
              "app-no-drag -mx-1 -my-1 flex min-w-0 items-center gap-1 overflow-x-auto px-2 py-1",
              spaces.length > 3 && "lila-tab-strip",
            )}
          >
            {spaces.map((space, idx) => {
              const pendingCount = space.pendingItems.filter(
                (p) => p.status === "pending",
              ).length;
              const hasRunningTask = space.bots.some(
                (b) => b.busy && Boolean(b.taskTitle),
              );
              const active = !appSettingsOpen && activeSpaceId === space.id;
              return (
                <ContextMenu key={space.id}>
                  <ContextMenuTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSpace(space.id);
                          if (appSettingsOpen) setAppSettingsOpen(false);
                        }}
                        aria-current={active ? "true" : undefined}
                        title={
                          idx < 9
                            ? `${space.name}（${formatShortcut(String(idx + 1))}）`
                            : space.name
                        }
                        className={cn(
                          "inline-flex h-7 max-w-[164px] shrink-0 items-center gap-1.5 rounded-lg border bg-clip-padding px-2.5 text-sm font-medium transition-colors active:scale-[0.98]",
                          active
                            ? "border-border bg-card text-card-foreground shadow-xs"
                            : "border-transparent text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                        )}
                      />
                    }
                  >
                    {space.icon === "user" ? (
                      <UserIcon className="size-3.5 shrink-0" />
                    ) : (
                      <LayoutGridIcon className="size-3.5 shrink-0" />
                    )}
                    <span className="truncate">{space.name}</span>
                    {pendingCount > 0 ? (
                      <span
                        aria-label={`${pendingCount} 项待拍板`}
                        className="ml-0.5 inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-warning/20 px-1 text-xs font-medium text-warning-foreground tabular-nums"
                      >
                        {pendingCount}
                      </span>
                    ) : hasRunningTask ? (
                      <StatusDot tone="info" pulse className="ml-0.5 shrink-0" />
                    ) : null}
                  </ContextMenuTrigger>
                  <ContextMenuContent className="w-40">
                    <ContextMenuItem
                      onClick={() => {
                        setActiveSpace(space.id);
                        setAppSettingsOpen(false);
                        openSpaceSettings("general");
                      }}
                      className="gap-2 text-xs"
                    >
                      <SlidersHorizontalIcon className="size-3.5" />
                      <span>空间设置与重命名</span>
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      disabled={spaces.length <= 1}
                      onClick={() => setConfirmArchive(space)}
                      className="gap-2 text-xs text-destructive-foreground focus:text-destructive-foreground"
                    >
                      <ArchiveIcon className="size-3.5" />
                      <span>归档此空间</span>
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              );
            })}
          </div>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="app-no-drag size-7 shrink-0 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                  onClick={() => setActiveDialog("new-space")}
                  aria-label="新建空间"
                />
              }
            >
              <PlusIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>新建空间</span>
              <Kbd>{SHORTCUTS.newSpace()}</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>

        {/* Right global actions */}
        <div className="app-no-drag flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                  onClick={() => setActiveDialog("cmd")}
                  aria-label="搜索历史与命令"
                />
              }
            >
              <SearchIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>搜索与命令</span>
              <Kbd>{SHORTCUTS.search()}</Kbd>
            </TooltipContent>
          </Tooltip>

          {!appSettingsOpen && view === "chat" && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    id="toggle-right-pane-btn"
                    variant="ghost"
                    size="icon-sm"
                    className={cn(
                      "size-7 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                      !rightClosed && "text-foreground",
                    )}
                    onClick={toggleRight}
                    aria-expanded={!rightClosed}
                    aria-label={rightClosed ? "展开右侧状态栏" : "收起右侧状态栏"}
                  />
                }
              >
                <PanelRightIcon className="size-3.5" />
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <span>{rightClosed ? "展开右侧栏" : "收起右侧栏"}</span>
                <Kbd>{SHORTCUTS.toggleRight()}</Kbd>
              </TooltipContent>
            </Tooltip>
          )}

          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="size-7 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                        aria-label="切换外观主题"
                      />
                    }
                  />
                }
              >
                {themeMode === "system" ? (
                  <MonitorIcon className="size-3.5" />
                ) : themeMode === "dark" ? (
                  <MoonIcon className="size-3.5" />
                ) : (
                  <SunIcon className="size-3.5" />
                )}
              </TooltipTrigger>
              <TooltipContent side="bottom">{themeTooltip}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-36">
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = themeMode === opt.mode;
                return (
                  <DropdownMenuItem
                    key={opt.mode}
                    onClick={() => setThemeMode(opt.mode)}
                    className="gap-2 text-xs"
                  >
                    <Icon className="size-3.5 text-muted-foreground" />
                    <span className="flex-1">{opt.label}</span>
                    {active && <CheckIcon className="size-3.5 text-foreground" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className={cn(
                    "size-7 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                    appSettingsOpen &&
                      "bg-card text-card-foreground shadow-2xs ring-1 ring-border",
                  )}
                  onClick={() =>
                    appSettingsOpen ? setAppSettingsOpen(false) : openAppSettings()
                  }
                  aria-label="应用设置"
                  aria-expanded={appSettingsOpen}
                />
              }
            >
              <SettingsIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>应用设置</span>
              <Kbd>{SHORTCUTS.settings()}</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>
      </header>

      <ConfirmDialog
        open={confirmArchive !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmArchive(null);
        }}
        title={confirmArchive ? `归档「${confirmArchive.name}」空间？` : "归档空间？"}
        description="归档后该空间将从顶部标签栏移除并停止主动展示，本地数据会继续保留。"
        confirmLabel="确认归档"
        onConfirm={() => {
          if (confirmArchive) {
            void archiveSpace(confirmArchive.id);
          }
        }}
      />
    </>
  );
}
