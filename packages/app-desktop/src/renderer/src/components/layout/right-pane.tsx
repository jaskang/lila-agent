import { useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, FileDiffIcon, HistoryIcon, PlusIcon } from "lucide-react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { TASK_STATUS_META } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function RightPane() {
  const space = useActiveSpace();
  const activeTopic = useWorkspaceStore((s) => s.activeTopic);
  const setActiveTopic = useWorkspaceStore((s) => s.setActiveTopic);
  const openTaskSheet = useWorkspaceStore((s) => s.openTaskSheet);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const mentionMember = useWorkspaceStore((s) => s.mentionMember);

  const [showTaskHistory, setShowTaskHistory] = useState(false);

  const topicNameById = new Map(space.topics.map((t) => [t.id, t.name]));

  // Pending items NEVER disappear under topic filtering: current topic first, others clearly labeled
  const allPending = space.pendingItems.filter((p) => p.status === "pending");
  const sortedPending =
    activeTopic === "all"
      ? allPending
      : [
          ...allPending.filter((p) => p.topic === activeTopic),
          ...allPending.filter((p) => p.topic !== activeTopic),
        ];

  const artifacts = space.artifacts.filter(
    (a) =>
      activeTopic === "all" || a.topic === "all" || a.topic === activeTopic,
  );

  const allTasks = space.tasks ?? [];

  const jumpToPending = (itemId: string, itemTopic: string) => {
    if (activeTopic !== "all" && itemTopic !== activeTopic) {
      setActiveTopic("all");
      window.setTimeout(() => {
        document
          .getElementById(`card-${itemId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
      return;
    }
    document
      .getElementById(`card-${itemId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const jumpToElement = (elementId: string) => {
    document
      .getElementById(elementId)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <aside className="lila-pane lila-right-pane flex min-h-0 min-w-0 flex-col overflow-hidden">
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-2.5 pt-3 pb-5">
        {/* Space Team (always expanded, integrated with active background tasks) */}
        <section className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-1.5 pb-1 text-[11.5px] font-semibold text-muted-foreground">
            <span>空间团队</span>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="size-[22px] rounded-md text-muted-foreground hover:bg-muted/55 hover:text-foreground"
                    onClick={() => setActiveDialog("add-bot")}
                    aria-label="添加团队成员"
                  />
                }
              >
                <PlusIcon className="size-3.5" />
              </TooltipTrigger>
              <TooltipContent side="left">添加团队成员</TooltipContent>
            </Tooltip>
          </div>

          <div className="flex flex-col gap-1">
            {space.bots.map((bot) => {
              const hasTask = Boolean(bot.taskTitle);
              const isLead = bot.isLead ?? bot.id.startsWith("lead");
              return (
                <button
                  key={bot.id}
                  type="button"
                  onClick={() =>
                    hasTask ? openTaskSheet(bot.taskId) : mentionMember(bot.name)
                  }
                  title={
                    hasTask
                      ? "点击查看执行轨迹与代码变更"
                      : isLead
                        ? "点击聚焦对话输入框"
                        : `点击 @${bot.name}`
                  }
                  className={cn(
                    "group flex w-full flex-col gap-1.5 rounded-lg px-2 text-left transition-colors hover:bg-muted/55 active:scale-[0.99]",
                    hasTask ? "py-2" : "py-[7px]",
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <Avatar size="sm" className="size-[22px]">
                        <AvatarFallback
                          className={cn(
                            "text-[11px] font-semibold",
                            isLead
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-foreground",
                          )}
                        >
                          {bot.avatar}
                        </AvatarFallback>
                      </Avatar>
                      <span className="truncate text-[12.5px] font-medium text-foreground">
                        {bot.name}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-muted-foreground">
                      {bot.tone !== "muted" && (
                        <StatusDot tone={bot.tone} pulse={bot.tone === "warning"} />
                      )}
                      <span>{bot.status}</span>
                    </span>
                  </div>

                  {bot.taskTitle && (
                    <div className="flex w-full flex-col gap-1 pl-[30px]">
                      <div className="flex min-w-0 items-center justify-between gap-1.5">
                        <span className="truncate text-[12px] text-muted-foreground">
                          {bot.taskTitle}
                        </span>
                        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/75 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground" />
                      </div>
                      {bot.tone === "info" && bot.progress !== null && (
                        <span className="mt-0.5 block h-[3px] w-full overflow-hidden rounded-full bg-foreground/8">
                          <span
                            className="block h-full rounded-full bg-info"
                            style={{ width: `${bot.progress}%` }}
                          />
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {allTasks.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowTaskHistory((v) => !v)}
                className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[11.5px] text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
              >
                <span className="inline-flex items-center gap-1.5">
                  <HistoryIcon className="size-3" />
                  <span>后台任务记录 ({allTasks.length})</span>
                </span>
                {showTaskHistory ? (
                  <ChevronDownIcon className="size-3" />
                ) : (
                  <ChevronRightIcon className="size-3" />
                )}
              </button>

              {showTaskHistory && (
                <div className="mt-1 flex flex-col gap-0.5 pl-1">
                  {allTasks.slice(0, 10).map((t) => {
                    const meta = TASK_STATUS_META[t.status] ?? {
                      label: t.status,
                      tone: "muted" as const,
                    };
                    const botName =
                      space.bots.find((b) => b.id === t.botId)?.name ?? "成员";
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => openTaskSheet(t.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/55"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <StatusDot tone={meta.tone} />
                          <span className="truncate text-foreground">
                            {t.title}
                          </span>
                        </span>
                        <span className="shrink-0 text-[10.5px] text-muted-foreground">
                          {botName} · {meta.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Pending Approvals (never hidden by topic filter) */}
        <section className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-1.5 pb-1 text-[11.5px] font-semibold text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              待我拍板
              {sortedPending.length > 0 && (
                <Badge
                  variant="secondary"
                  className="h-5 rounded-md bg-warning/12 px-1.5 text-[11px] font-medium text-warning-foreground tabular-nums"
                >
                  {sortedPending.length}
                </Badge>
              )}
            </span>
          </div>

          {sortedPending.length === 0 ? (
            <div className="px-2 py-3 text-center text-xs text-muted-foreground/75">
              暂无待拍板事项
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {sortedPending.map((item) => {
                const otherTopic =
                  activeTopic !== "all" && item.topic !== activeTopic;
                const topicLabel =
                  item.topic && item.topic !== "all"
                    ? topicNameById.get(item.topic)
                    : "通用";
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => jumpToPending(item.id, item.topic)}
                    className="group flex w-full flex-col gap-0.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/55 active:scale-[0.99]"
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-1.5">
                        <span
                          title={item.channel}
                          className="mt-px inline-flex size-[18px] shrink-0 items-center justify-center text-muted-foreground transition-colors group-hover:text-foreground"
                        >
                          <ChannelGlyph icon={item.icon} />
                        </span>
                        <span className="text-[12.5px] leading-[1.45] font-medium text-foreground">
                          {item.shortTitle}
                        </span>
                      </div>
                      <StatusDot tone="warning" pulse className="mt-1.5 shrink-0" />
                    </div>
                    <span className="flex items-center gap-1.5 pl-[24px] text-[11.5px] text-muted-foreground">
                      <span className="truncate">{item.shortMeta}</span>
                      {otherTopic && topicLabel && (
                        <span className="shrink-0 rounded bg-muted px-1 py-0.2 text-[10px] text-muted-foreground">
                          {topicLabel}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Artifacts */}
        <section className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-1.5 pb-1 text-[11.5px] font-semibold text-muted-foreground">
            <span>最近产出</span>
          </div>

          {artifacts.length === 0 ? (
            <div className="px-2 py-3 text-center text-xs text-muted-foreground/75">
              任务产出与简报将在此呈现
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {artifacts.map((art) => (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => {
                    if (art.action === "sheet") {
                      openTaskSheet(art.taskId);
                    } else if (art.action.startsWith("jump:")) {
                      jumpToElement(art.action.slice(5));
                    }
                  }}
                  className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground active:scale-[0.99]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FileDiffIcon className="size-3.5 shrink-0" />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[12.5px] font-medium text-foreground">
                        {art.title}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                        {art.diffAdd !== undefined && art.diffDel !== undefined ? (
                          <>
                            <span className="text-success-foreground">+{art.diffAdd}</span>
                            <span className="text-destructive-foreground">-{art.diffDel}</span>
                          </>
                        ) : (
                          art.meta
                        )}
                      </span>
                    </span>
                  </span>
                  <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/75 transition-colors group-hover:text-foreground" />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
