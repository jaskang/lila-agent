import {
  LayoutGridIcon,
  MoonIcon,
  PanelLeftIcon,
  PlusIcon,
  SearchIcon,
  SunIcon,
  UserIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";

export function TopTitlebar() {
  const spaces = useWorkspaceStore((s) => s.spaces);
  const activeSpaceId = useWorkspaceStore((s) => s.activeSpaceId);
  const view = useWorkspaceStore((s) => s.view);
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
  const dark = useWorkspaceStore((s) => s.dark);
  const setActiveSpace = useWorkspaceStore((s) => s.setActiveSpace);
  const toggleLeft = useWorkspaceStore((s) => s.toggleLeft);
  const setDark = useWorkspaceStore((s) => s.setDark);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);

  const isElectronMac =
    typeof navigator !== "undefined" &&
    navigator.userAgent.includes("Electron") &&
    navigator.userAgent.includes("Mac");

  return (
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
          <TooltipContent side="bottom">展开 / 收起左侧栏</TooltipContent>
        </Tooltip>
      </div>

      {/* Space Tabs aligned flush with center main pane */}
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <div className="app-no-drag -mx-0.5 -my-1 flex min-w-0 items-center gap-1 overflow-x-auto px-0.5 py-1">
          {spaces.map((space) => {
            const pendingCount = space.pendingItems.filter(
              (p) => p.status === "pending",
            ).length;
            const active = view !== "app-settings" && activeSpaceId === space.id;
            return (
              <button
                key={space.id}
                type="button"
                onClick={() => setActiveSpace(space.id)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border bg-clip-padding px-2.5 text-[12.5px] font-medium transition-colors active:scale-[0.98]",
                  active
                    ? "border-border bg-card text-card-foreground shadow-xs"
                    : "border-transparent text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                {space.icon === "user" ? (
                  <UserIcon className="size-3.5" />
                ) : (
                  <LayoutGridIcon className="size-3.5" />
                )}
                <span>{space.name}</span>
                {pendingCount > 0 && (
                  <StatusDot tone="warning" className="ml-0.5" />
                )}
              </button>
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
          <TooltipContent side="bottom">新建空间</TooltipContent>
        </Tooltip>
      </div>

      {/* Right actions */}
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
          <TooltipContent side="bottom">搜索与命令 (⌘K)</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7 rounded-lg text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                onClick={() => setDark()}
                aria-label="切换浅色或深色主题"
              />
            }
          >
            {dark ? <SunIcon className="size-3.5" /> : <MoonIcon className="size-3.5" />}
          </TooltipTrigger>
          <TooltipContent side="bottom">切换浅色 / 深色</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
