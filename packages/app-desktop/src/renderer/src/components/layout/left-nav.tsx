import {
  BookOpenIcon,
  MessageSquareIcon,
  PlugIcon,
  RefreshCwIcon,
  RssIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore, type ViewMode } from "@/store/workspace-store";

interface NavItem {
  id: ViewMode;
  label: string;
  icon: typeof MessageSquareIcon;
  count?: number;
}

export function LeftNav() {
  const space = useActiveSpace();
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
  const view = useWorkspaceStore((s) => s.view);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const coreUrl = useWorkspaceStore((s) => s.coreUrl);
  const lastCoreSyncAt = useWorkspaceStore((s) => s.lastCoreSyncAt);
  const setView = useWorkspaceStore((s) => s.setView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const requestCoreReconnect = useWorkspaceStore((s) => s.requestCoreReconnect);

  const lastSyncClock = lastCoreSyncAt
    ? new Date(lastCoreSyncAt).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : null;

  const unreadEventsCount = space.events.filter((e) => !e.digested).length;

  const primaryItems: NavItem[] = [
    {
      id: "chat",
      label: "对话",
      icon: MessageSquareIcon,
    },
    {
      id: "feed",
      label: "外部动态",
      icon: RssIcon,
      count: unreadEventsCount > 0 ? unreadEventsCount : undefined,
    },
    {
      id: "memories",
      label: "记忆",
      icon: BookOpenIcon,
    },
    {
      id: "scopes",
      label: "空间连接",
      icon: PlugIcon,
    },
  ];

  const renderNavBtn = (item: NavItem) => {
    const Icon = item.icon;
    const active = view === item.id;
    return (
      <Tooltip key={item.id}>
        <TooltipTrigger
          render={
            <button
              type="button"
              onClick={() => setView(item.id)}
              aria-label={
                item.count
                  ? `${item.label}，${item.count} 条未汇总`
                  : item.label
              }
              title={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "lila-nav-btn relative flex min-h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors active:scale-[0.98]",
                active
                  ? "bg-background font-medium text-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
              )}
            />
          }
        >
          <span className="flex min-w-0 items-center gap-2">
            <Icon className="size-4 shrink-0" />
            <span className="lila-nav-hide-rail truncate">{item.label}</span>
          </span>
          {item.count !== undefined && (
            <>
              <span className="lila-nav-hide-rail shrink-0 text-xs text-muted-foreground tabular-nums">
                {item.count}
              </span>
              <span
                aria-hidden="true"
                className="lila-nav-dot-rail absolute top-1.5 right-1.5 hidden size-1.5 rounded-full bg-foreground"
              />
            </>
          )}
        </TooltipTrigger>
        <TooltipContent side="right" className="hidden max-[1188px]:block">
          {item.label}
        </TooltipContent>
      </Tooltip>
    );
  };

  return (
    <nav
      id="workspace-navigation"
      aria-label="空间导航"
      inert={leftClosed}
      className="lila-left-pane flex min-h-0 min-w-0 flex-col overflow-hidden transition-opacity duration-150"
    >
      <div className="lila-nav-section flex flex-1 flex-col gap-1 overflow-y-auto px-1.5 py-2">
        {primaryItems.map(renderNavBtn)}
      </div>

      <div className="lila-nav-section flex shrink-0 flex-col gap-1 px-1.5 py-2">
        {renderNavBtn({
          id: "space-settings",
          label: "空间设置",
          icon: SlidersHorizontalIcon,
        })}

        {coreStatus !== "connected" && (
          <Popover>
            <Tooltip>
              <TooltipTrigger
                render={
                  <PopoverTrigger
                    render={
                      <button
                        type="button"
                        className="lila-nav-btn flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
                        aria-label="查看后台服务状态"
                      />
                    }
                  />
                }
              >
                <StatusDot
                  tone={
                    coreStatus === "connecting" || coreStatus === "reconnecting"
                      ? "warning"
                      : "muted"
                  }
                />
                <span className="lila-nav-hide-rail truncate">
                  {coreStatus === "reconnecting"
                    ? "重连中…"
                    : coreStatus === "connecting"
                      ? "连接中…"
                      : "预览模式"}
                </span>
              </TooltipTrigger>
              <TooltipContent side="right" className="hidden max-[1188px]:block">
                本地服务状态
              </TooltipContent>
            </Tooltip>
            <PopoverContent side="right" align="end" className="w-64 p-3">
              <div className="flex flex-col gap-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    本地后台服务（Core）
                  </span>
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <StatusDot
                      tone={
                        coreStatus === "connecting" || coreStatus === "reconnecting"
                          ? "warning"
                          : "muted"
                      }
                    />
                    {coreStatus === "reconnecting"
                      ? "重连中"
                      : coreStatus === "connecting"
                        ? "连接中"
                        : "未连接"}
                  </span>
                </div>
                <div className="rounded-lg bg-surface px-2.5 py-2 text-muted-foreground">
                  <div className="select-text truncate font-mono text-xs text-foreground">
                    {coreUrl}
                  </div>
                  <div className="mt-0.5">
                    {lastSyncClock ? `上次同步 ${lastSyncClock}` : "尚未完成桌面同步"}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-7 px-2 text-xs text-muted-foreground"
                    onClick={() => openAppSettings("appearance")}
                  >
                    服务设置
                  </Button>
                  {window.lila !== undefined && (
                    <Button
                      type="button"
                      size="xs"
                      className="h-7 gap-1 px-2.5 text-xs"
                      onClick={requestCoreReconnect}
                    >
                      <RefreshCwIcon className="size-3" />
                      <span>重试连接</span>
                    </Button>
                  )}
                </div>
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </nav>
  );
}
