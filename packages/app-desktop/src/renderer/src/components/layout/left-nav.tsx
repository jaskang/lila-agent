import {
  BookOpenIcon,
  MessageSquareIcon,
  PlugIcon,
  RssIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore, type ViewMode } from "@/store/workspace-store";

interface NavItem {
  id: ViewMode;
  label: string;
  icon: typeof MessageSquareIcon;
  count?: number;
  badgeTone?: "warning" | "muted";
  showRailDot?: "warning" | "info";
}

export function LeftNav() {
  const space = useActiveSpace();
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
  const view = useWorkspaceStore((s) => s.view);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const setView = useWorkspaceStore((s) => s.setView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);

  const pendingCount = space.pendingItems.filter(
    (p) => p.status === "pending",
  ).length;
  const unreadEventsCount = space.events.filter((e) => !e.digested).length;
  const enabledScopesCount = space.scopes.filter((s) => s.enabled).length;

  const primaryItems: NavItem[] = [
    {
      id: "chat",
      label: "对话",
      icon: MessageSquareIcon,
      count: pendingCount > 0 ? pendingCount : undefined,
      badgeTone: pendingCount > 0 ? "warning" : undefined,
      showRailDot: pendingCount > 0 ? "warning" : undefined,
    },
    {
      id: "feed",
      label: "动态与简报",
      icon: RssIcon,
      count: unreadEventsCount > 0 ? unreadEventsCount : undefined,
      badgeTone: "muted",
      showRailDot: unreadEventsCount > 0 ? "info" : undefined,
    },
    {
      id: "memories",
      label: "空间记忆",
      icon: BookOpenIcon,
      count: space.memories.length > 0 ? space.memories.length : undefined,
      badgeTone: "muted",
    },
    {
      id: "scopes",
      label: "数据源",
      icon: PlugIcon,
      count: enabledScopesCount > 0 ? enabledScopesCount : undefined,
      badgeTone: "muted",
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
              title={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "lila-nav-btn relative flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors active:scale-[0.98]",
                active
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
              )}
            />
          }
        >
          <span className="flex min-w-0 items-center gap-2">
            <Icon className="size-3.5 shrink-0" />
            <span className="lila-nav-hide-rail truncate">{item.label}</span>
          </span>
          {item.count !== undefined &&
            (item.badgeTone === "warning" ? (
              <span className="lila-nav-hide-rail inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-md bg-warning/15 px-1.5 text-[11px] font-medium text-warning-foreground tabular-nums">
                {item.count}
              </span>
            ) : (
              <span className="lila-nav-hide-rail shrink-0 text-[11.5px] text-muted-foreground/75 tabular-nums">
                {item.count}
              </span>
            ))}
          {item.showRailDot && (
            <span
              aria-hidden="true"
              className={cn(
                "lila-nav-dot-rail absolute top-[7px] right-[7px] hidden size-1.5 rounded-full ring-[1.5px] ring-background",
                item.showRailDot === "warning" ? "bg-warning" : "bg-info",
              )}
            />
          )}
        </TooltipTrigger>
        <TooltipContent side="right" className="hidden max-[1120px]:block">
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
      className="lila-pane lila-left-pane flex min-h-0 min-w-0 flex-col overflow-hidden transition-opacity duration-150"
    >
      <div className="lila-nav-section flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-2.5">
        <div className="lila-nav-hide-rail px-2.5 pt-0.5 pb-1.5 text-[11px] font-medium text-muted-foreground">
          {space.name}空间
        </div>
        {primaryItems.map(renderNavBtn)}
      </div>

      <div className="lila-nav-section flex shrink-0 flex-col gap-0.5 p-2 shadow-[inset_0_1px_0_var(--border)]">
        {renderNavBtn({
          id: "space-settings",
          label: "空间设置",
          icon: SlidersHorizontalIcon,
        })}

        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={() => openAppSettings("appearance")}
                className="lila-nav-btn flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
                aria-label="查看本地 Core 运行状态"
              />
            }
          >
            <StatusDot
              tone={
                coreStatus === "connected"
                  ? "success"
                  : coreStatus === "connecting" || coreStatus === "reconnecting"
                    ? "warning"
                    : "muted"
              }
            />
            <span className="lila-nav-hide-rail truncate">
              {coreStatus === "connected"
                ? "Core 运行中"
                : coreStatus === "reconnecting"
                  ? "Core 重连中"
                  : coreStatus === "connecting"
                    ? "Core 连接中"
                    : "本地预览模式"}
            </span>
          </TooltipTrigger>
          <TooltipContent side="right" className="hidden max-[1120px]:block">
            {coreStatus === "connected" ? "Core 运行中" : "Core 状态"}
          </TooltipContent>
        </Tooltip>
      </div>
    </nav>
  );
}
