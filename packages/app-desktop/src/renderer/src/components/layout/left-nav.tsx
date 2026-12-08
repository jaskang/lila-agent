import {
  BookOpenIcon,
  MessageSquareIcon,
  PlugIcon,
  RssIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore, type ViewMode } from "@/store/workspace-store";

interface NavItem {
  id: ViewMode;
  label: string;
  icon: typeof MessageSquareIcon;
  count?: number;
  showRailDot?: boolean;
}

export function LeftNav() {
  const space = useActiveSpace();
  const leftClosed = useWorkspaceStore((s) => s.leftClosed);
  const view = useWorkspaceStore((s) => s.view);
  const setView = useWorkspaceStore((s) => s.setView);

  const primaryItems: NavItem[] = [
    { id: "chat", label: "对话", icon: MessageSquareIcon },
    {
      id: "feed",
      label: "动态与简报",
      icon: RssIcon,
      count: space.events.length > 0 ? space.events.length : undefined,
      showRailDot: space.events.length > 0,
    },
    { id: "memories", label: "空间记忆", icon: BookOpenIcon },
    { id: "scopes", label: "数据源", icon: PlugIcon },
  ];

  const bottomItems: NavItem[] = [
    { id: "space-settings", label: "空间设置", icon: SlidersHorizontalIcon },
    { id: "app-settings", label: "应用设置", icon: SettingsIcon },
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
          {item.count !== undefined && (
            <span className="lila-nav-hide-rail shrink-0 text-[11.5px] text-muted-foreground/75 tabular-nums">
              {item.count}
            </span>
          )}
          {item.showRailDot && (
            <span
              aria-hidden="true"
              className="lila-nav-dot-rail hidden size-1.5 rounded-full bg-info ring-[1.5px] ring-background absolute top-[7px] right-[7px]"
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
        {bottomItems.map(renderNavBtn)}
      </div>
    </nav>
  );
}
