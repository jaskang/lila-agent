import type { Task } from "@lila/protocol";
import { coreClient } from "@/lib/core-client";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { PANE, selectRightClosed } from "@/store/workspace-store";
import {
  AlertCircleIcon,
  AtSignIcon,
  BookOpenIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  FileDiffIcon,
  HistoryIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  formatCronHuman,
  formatElapsedDuration,
  TASK_STATUS_META,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function RightPane({
  embedded = false,
  onResizingChange,
}: {
  embedded?: boolean;
  onResizingChange?: (resizing: boolean) => void;
}) {
  const space = useActiveSpace();
  const activeTopic = useWorkspaceStore((s) => s.activeTopic);
  const view = useWorkspaceStore((s) => s.view);
  const rightClosed = useWorkspaceStore(selectRightClosed);
  const rightPaneWidth = useWorkspaceStore((s) => s.rightPaneWidth);
  const setRightPaneWidth = useWorkspaceStore((s) => s.setRightPaneWidth);
  const jumpToElement = useWorkspaceStore((s) => s.jumpToElement);
  const openTaskSheet = useWorkspaceStore((s) => s.openTaskSheet);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const mentionMember = useWorkspaceStore((s) => s.mentionMember);
  const setView = useWorkspaceStore((s) => s.setView);
  const openSpaceSettings = useWorkspaceStore((s) => s.openSpaceSettings);

  const containerRef = useRef<HTMLDivElement>(null);
  const compact = useWorkspaceStore((s) => s.compactLayout);
  const isHidden = rightClosed || view !== "chat";

  useEffect(() => {
    if (!isHidden) return;
    const container = containerRef.current;
    const activeEl = document.activeElement;
    if (container && activeEl && container.contains(activeEl)) {
      document.getElementById("toggle-right-pane-btn")?.focus();
    }
  }, [isHidden]);

  const [showTaskHistory, setShowTaskHistory] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasRunningBot = space.bots.some(
    (b) => b.busy && b.tone === "info" && Boolean(b.taskStartedAt),
  );

  useEffect(() => {
    if (!hasRunningBot) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasRunningBot]);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = rightPaneWidth;
    setResizing(true);
    onResizingChange?.(true);

    const onMove = (moveEvent: PointerEvent) => {
      const delta = startX - moveEvent.clientX;
      setRightPaneWidth(startWidth + delta);
    };
    const onUp = () => {
      setResizing(false);
      onResizingChange?.(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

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

  const allTasks = space.tasks ?? [];
  const connected = useWorkspaceStore((s) => s.coreStatus === "connected");
  const [older, setOlder] = useState<Task[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [filter, setFilter] = useState("");
  const currentIds = new Set(allTasks.map((task) => task.id));
  const history = [...allTasks, ...older.filter((task) => !currentIds.has(task.id))];
  const hasMore = history.length >= 50 && !exhausted;
  const matches = history.filter((task) =>
    [
      task.title,
      space.bots.find((b) => b.id === task.botId)?.name,
      TASK_STATUS_META[task.status]?.label,
    ]
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  async function loadOlder() {
    const beforeTaskId = history.at(-1)?.id;
    if (!beforeTaskId || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await coreClient.request<{ tasks: Task[]; hasMore: boolean }>({
        type: "task.list",
        spaceId: space.id,
        beforeTaskId,
      });
      setOlder((previous) => [...previous, ...page.tasks]);
      setExhausted(!page.hasMore);
    } catch {
      toast.add({ title: "读取历史任务失败，请重试", type: "error" });
    } finally {
      setLoadingOlder(false);
    }
  }
  const attentionTasks = allTasks.filter(
    (t) => t.status === "failed" || t.status === "interrupted",
  );
  const runningBots = space.bots.filter((b) => Boolean(b.taskTitle) && b.busy);

  const artifacts = space.artifacts.filter(
    (a) =>
      activeTopic === "all" || a.topic === "all" || a.topic === activeTopic,
  );
  const activeSchedules = space.schedules.filter((sc) => sc.enabled);
  const isQuietSpace =
    sortedPending.length === 0 &&
    attentionTasks.length === 0 &&
    runningBots.length === 0 &&
    artifacts.length === 0;

  return (
    <div
      ref={containerRef}
      style={{ width: embedded || compact ? "100%" : isHidden ? 0 : rightPaneWidth }}
      inert={isHidden}
      aria-hidden={isHidden || undefined}
      className={cn(
        "relative flex min-h-0 min-w-0 flex-col",
        !embedded && "lila-right-pane",
        embedded && "flex-1",
      )}
    >
      {/* Centered drag handle in the 6px gap between center and right panes (double-click resets to 256px) */}
      <div
        hidden={embedded || compact}
        role="separator"
        aria-orientation="vertical"
        aria-label="调整右侧栏宽度（双击恢复默认）"
        title="拖拽调整宽度（双击恢复默认）"
        tabIndex={0}
        aria-valuemin={PANE.min}
        aria-valuemax={PANE.max}
        aria-valuenow={rightPaneWidth}
        onKeyDown={(e) => {
          if (!["ArrowLeft", "ArrowRight", "Enter", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          setRightPaneWidth(
            e.key === "Enter"
              ? PANE.default
              : e.key === "Home"
                ? PANE.min
                : e.key === "End"
                  ? PANE.max
                  : rightPaneWidth + (e.key === "ArrowLeft" ? 8 : -8),
          );
        }}
        onPointerDown={startResize}
        onDoubleClick={() => setRightPaneWidth(PANE.default)}
        className="group/handle absolute inset-y-2.5 -left-[8px] z-20 flex w-[10px] cursor-col-resize justify-center"
      >
        <span
          className={cn(
            "h-full w-0.5 rounded-full transition-colors",
            resizing
              ? "bg-ring/70"
              : "bg-transparent group-hover/handle:bg-ring/50",
          )}
        />
      </div>

      <aside
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden",
          !embedded && "lila-pane",
        )}
      >
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-2.5 pt-3 pb-5">
          {/* 1. Pending Approvals (ALWAYS FIRST — strictly 1:1 with pendingItems) */}
          {sortedPending.length > 0 && (
            <section className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1.5 pb-1 text-xs font-semibold text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <StatusDot tone="warning" pulse />
                  <span>待我拍板</span>
                  <Badge
                    variant="secondary"
                    className="h-5 rounded-md bg-warning/15 px-1.5 text-xs font-medium text-warning-foreground tabular-nums"
                  >
                    {sortedPending.length}
                  </Badge>
                </span>
              </div>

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
                      onClick={() =>
                        jumpToElement(`card-${item.id}`, {
                          clearTopic: otherTopic,
                        })
                      }
                      className="group flex min-h-9 w-full flex-col gap-0.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/55 active:scale-[0.99]"
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-1.5">
                          <span
                            title={item.channel}
                            className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground transition-colors group-hover:text-foreground"
                          >
                            <ChannelGlyph icon={item.icon} />
                          </span>
                          <span title={item.shortTitle} className="line-clamp-2 min-w-0 text-sm leading-snug font-medium wrap-anywhere text-foreground">
                            {item.shortTitle}
                          </span>
                        </div>
                        <StatusDot
                          tone={item.kind === "command" ? "destructive" : "warning"}
                          className="mt-1.5 shrink-0"
                        />
                      </div>
                      <span className="flex w-full min-w-0 items-center gap-1.5 pl-[22px] text-xs text-muted-foreground">
                        <span className="truncate">{item.shortMeta}</span>
                        {otherTopic && topicLabel && (
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                            {topicLabel}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 1b. Attention Tasks (Failed / Interrupted tasks clearly separated from approvals) */}
          {attentionTasks.length > 0 && (
            <section className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1.5 pb-1 text-xs font-semibold text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <StatusDot tone="destructive" />
                  <span>需排查异常</span>
                  <Badge
                    variant="secondary"
                    className="h-5 rounded-md bg-destructive/10 px-1.5 text-xs font-medium text-destructive-foreground tabular-nums"
                  >
                    {attentionTasks.length}
                  </Badge>
                </span>
              </div>

              <div className="flex flex-col gap-0.5">
                {attentionTasks.slice(0, 3).map((t) => {
                  const botName =
                    space.bots.find((b) => b.id === t.botId)?.name ?? "成员";
                  const meta = TASK_STATUS_META[t.status] ?? {
                    label: t.status,
                    tone: "destructive" as const,
                  };
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => openTaskSheet(t.id)}
                      className="group flex min-h-9 w-full flex-col gap-0.5 rounded-lg bg-destructive/5 px-2 py-2 text-left transition-colors hover:bg-destructive/10 active:scale-[0.99]"
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <AlertCircleIcon className="size-3.5 shrink-0 text-destructive-foreground" />
                          <span className="truncate text-sm font-medium text-foreground">
                            {t.title}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs font-medium text-destructive-foreground">
                          {meta.label}
                        </span>
                      </div>
                      <span className="truncate pl-5 text-xs text-muted-foreground">
                        {botName} · 查看详情与恢复
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 2. Running Tasks (shown when any worker is actively running) */}
          {runningBots.length > 0 && (
            <section className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1.5 pb-1 text-xs font-semibold text-muted-foreground">
                <span>进行中的任务</span>
                <span className="tabular-nums text-muted-foreground/75">
                  {runningBots.length}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                {runningBots.map((bot) => {
                  const isRunning = bot.busy && bot.tone === "info";
                  const elapsed =
                    isRunning && bot.taskStartedAt
                      ? formatElapsedDuration(bot.taskStartedAt, nowMs)
                      : "";
                  return (
                    <button
                      key={bot.id}
                      type="button"
                      onClick={() => openTaskSheet(bot.taskId)}
                      className="group flex w-full flex-col gap-1.5 rounded-lg bg-surface px-2.5 py-2 text-left transition-colors hover:bg-muted/70 active:scale-[0.99]"
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar size="sm" className="size-6">
                            <AvatarFallback className="bg-background text-xs font-semibold text-foreground ring-1 ring-border">
                              {bot.avatar}
                            </AvatarFallback>
                          </Avatar>
                          <span className="truncate text-sm font-medium text-foreground">
                            {bot.name}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                          <StatusDot tone={bot.tone} />
                          <span>{elapsed || bot.status}</span>
                        </span>
                      </div>
                      <div className="flex w-full flex-col gap-1 pl-8">
                        <div className="flex min-w-0 items-center justify-between gap-1.5">
                          <span className="truncate text-xs text-foreground">
                            {bot.taskTitle}
                          </span>
                          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/75 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground" />
                        </div>
                        {isRunning && bot.taskDesc && (
                          <span className="truncate text-xs text-muted-foreground">
                            {bot.taskDesc}
                          </span>
                        )}
                        {isRunning && (
                          <span className="mt-0.5 block h-[3px] w-full overflow-hidden rounded-full bg-foreground/8">
                            <span className="lila-indeterminate-bar block h-full rounded-full bg-info" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Recent Artifacts */}
          {artifacts.length > 0 && (
            <section className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1.5 pb-1 text-xs font-semibold text-muted-foreground">
                <span>最近产出</span>
              </div>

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
                    className="group flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground active:scale-[0.99]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FileDiffIcon className="size-3.5 shrink-0" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-medium text-foreground">
                          {art.title}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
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
            </section>
          )}

          {/* 4. Space Team (compact, predictable click menu) */}
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between px-1.5 text-xs font-semibold text-muted-foreground">
              <span>空间团队 ({space.bots.length})</span>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-7 rounded-md text-muted-foreground hover:bg-muted/55 hover:text-foreground"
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

            <div className="flex flex-wrap gap-1.5 px-1">
              {space.bots.map((bot) => {
                const isLead = bot.isLead ?? bot.id.startsWith("lead");
                const botTasks = allTasks.filter((t) => t.botId === bot.id);
                const latestTask = botTasks[0] ?? null;

                return (
                  <DropdownMenu key={bot.id}>
                    <DropdownMenuTrigger
                      render={
                        <button
                          type="button"
                          title={`${bot.name} · ${bot.status}`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted active:scale-[0.98]"
                        />
                      }
                    >
                      <Avatar size="sm" className="size-5">
                        <AvatarFallback
                          className={cn(
                            "text-xs font-semibold",
                            isLead
                              ? "bg-primary text-primary-foreground"
                              : "bg-background text-foreground ring-1 ring-border",
                          )}
                        >
                          {bot.avatar}
                        </AvatarFallback>
                      </Avatar>
                      <span className="max-w-[76px] truncate">{bot.name}</span>
                      {bot.tone !== "muted" && <StatusDot tone={bot.tone} />}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <div className="px-2 py-1.5">
                        <div className="text-sm font-medium text-foreground">
                          {bot.name}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {bot.role || (isLead ? "空间总管" : "专业成员")} · {bot.status}
                        </div>
                      </div>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="gap-2 text-sm"
                        onClick={() => mentionMember(bot.name)}
                      >
                        <AtSignIcon className="size-3.5 text-muted-foreground" />
                        <span>{isLead ? "聚焦对话输入框" : `@${bot.name} 交代任务`}</span>
                      </DropdownMenuItem>
                      {(bot.taskId || latestTask) && (
                        <DropdownMenuItem
                          className="gap-2 text-sm"
                          onClick={() => openTaskSheet(bot.taskId ?? latestTask?.id)}
                        >
                          <TerminalIcon className="size-3.5 text-muted-foreground" />
                          <span className="truncate">
                            查看最近任务：{bot.taskTitle ?? latestTask?.title}
                          </span>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="gap-2 text-sm"
                        onClick={() => openSpaceSettings("team")}
                      >
                        <SlidersHorizontalIcon className="size-3.5 text-muted-foreground" />
                        <span>配置驱动与模型</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                );
              })}
            </div>

            {allTasks.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowTaskHistory((v) => !v)}
                  className="flex min-h-8 w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <HistoryIcon className="size-3.5" />
                    <span>
                      后台任务记录 ({hasMore ? "最近 " : ""}
                      {history.length})
                    </span>
                  </span>
                  {showTaskHistory ? (
                    <ChevronDownIcon className="size-3.5" />
                  ) : (
                    <ChevronRightIcon className="size-3.5" />
                  )}
                </button>

                {showTaskHistory && (
                  <div className="mt-1 flex flex-col gap-0.5 pl-1">
                    {history.length > 10 && (
                      <Input
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        aria-label="筛选已加载的任务"
                        placeholder="任务名、成员或状态"
                      />
                    )}
                    {matches.length === 0 && (
                      <p className="text-xs text-muted-foreground">已加载的任务中没有匹配项</p>
                    )}
                    {matches.map((t) => {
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
                          className="flex min-h-8 w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/55"
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <StatusDot tone={meta.tone} />
                            <span className="truncate text-foreground">
                              {t.title}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {botName} · {meta.label}
                          </span>
                        </button>
                      );
                    })}
                    {hasMore && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={loadingOlder || !connected}
                        onClick={loadOlder}
                      >
                        {!connected
                          ? "连接后可查看历史"
                          : loadingOlder
                            ? "加载中…"
                            : "加载更早任务"}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 5. Quiet-state context anchor (prevents 85% blank pane on light spaces) */}
          {isQuietSpace && (
            <section className="flex flex-col gap-2 px-1">
              <div className="rounded-xl bg-surface p-3 text-xs leading-relaxed text-muted-foreground">
                <div className="font-medium text-foreground">暂无待拍板与后台任务</div>
                <p className="mt-1">
                  写操作确认卡片、阻塞提问与专业成员的异步执行进度会自动置顶在此，不会被长对话刷走。
                </p>
              </div>
              <div className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => setView("memories")}
                  className="flex min-h-8 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <BookOpenIcon className="size-3.5 shrink-0" />
                    <span>空间记忆</span>
                  </span>
                  <span className="tabular-nums text-muted-foreground/75">
                    {space.memories.length} 条
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openSpaceSettings("schedules")}
                  className="flex min-h-8 w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/55 hover:text-foreground"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ClockIcon className="size-3.5 shrink-0" />
                    <span>定时汇报</span>
                  </span>
                  <span className="max-w-[110px] truncate tabular-nums text-muted-foreground/75">
                    {activeSchedules.length > 0
                      ? formatCronHuman(activeSchedules[0]!.cron)
                      : "未开启"}
                  </span>
                </button>
              </div>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
