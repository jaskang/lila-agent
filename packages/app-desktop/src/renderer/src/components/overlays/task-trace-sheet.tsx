import { useDraft } from "@/hooks/use-draft";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import { isDesktopOffline } from "@/store/workspace-store";
import { AlertCircleIcon, ChevronDownIcon, PlayIcon, RotateCwIcon, SquareIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { StatusDot } from "@/components/icons/brand-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  EXECUTOR_DISPLAY_NAMES,
  isExternalAgentExecutor,
  TASK_STATUS_META,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

const STEP_TYPE_LABELS: Record<string, string> = {
  thought: "分析思考中",
  tool_call: "调用工具",
  tool_result: "获取工具结果",
  steer: "收到补充指令",
  artifact: "生成任务产出",
};

const DIFF_PREVIEW_LIMIT = 160;

const stepClockFormat = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function parseDiffLines(
  diffText: string,
): Array<{ variant?: "added" | "removed"; text: string }> {
  return diffText.split("\n").map((line) => {
    if (line.startsWith("+") && !line.startsWith("+++")) {
      return { variant: "added" as const, text: line };
    }
    if (line.startsWith("-") && !line.startsWith("---")) {
      return { variant: "removed" as const, text: line };
    }
    return { text: line };
  });
}

function formatStepText(
  stepType: string,
  payload: Record<string, unknown>,
): string {
  if (typeof payload.summary === "string" && payload.summary.trim()) {
    return payload.summary;
  }
  if (typeof payload.instruction === "string" && payload.instruction.trim()) {
    return `补充要求：${payload.instruction}`;
  }
  if (typeof payload.toolName === "string" && payload.toolName.trim()) {
    return `${STEP_TYPE_LABELS[stepType] ?? "执行步骤"}：${payload.toolName}`;
  }
  return STEP_TYPE_LABELS[stepType] ?? "执行步骤";
}

export function TaskTraceSheet() {
  const space = useActiveSpace();
  const open = useWorkspaceStore((s) => s.sheetOpen);
  const activeTaskId = useWorkspaceStore((s) => s.activeTaskId);
  const activeTaskDetail = useWorkspaceStore((s) => s.activeTaskDetail);
  const loadingTaskDetail = useWorkspaceStore((s) => s.loadingTaskDetail);
  const taskDetailError = useWorkspaceStore((s) => s.taskDetailError);
  const setSheetOpen = useWorkspaceStore((s) => s.setSheetOpen);
  const openTaskSheet = useWorkspaceStore((s) => s.openTaskSheet);
  const addSteerStep = useWorkspaceStore((s) => s.addSteerStep);
  const cancelActiveTask = useWorkspaceStore((s) => s.cancelActiveTask);
  const resumeActiveTask = useWorkspaceStore((s) => s.resumeActiveTask);

  const [steerText, setSteerText, clearSteer] = useDraft(
    "task-steer:" + space.id + ":" + activeTaskId,
    "",
  );
  const offline = useWorkspaceStore(isDesktopOffline);
  const [sending, setSending] = useState<string | null>(null);
  const [resuming, setResuming] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [showFullDiff, setShowFullDiff] = useState(false);

  useEffect(() => {
    setShowFullDiff(false);
  }, [activeTaskId]);
  const jump = useWorkspaceStore((s) => s.jumpToElement);
  const pending = space.pendingItems.find(
    (item) => activeTaskId && item.taskId === activeTaskId && item.status === "pending",
  );

  const task = activeTaskDetail?.task ?? null;
  const fallbackTaskSummary = activeTaskId
    ? space.tasks?.find((t) => t.id === activeTaskId) ?? null
    : null;
  const displayTask = task ?? fallbackTaskSummary;
  const taskBot = displayTask
    ? space.bots.find((b) => b.id === displayTask.botId)
    : null;

  const statusMeta = displayTask
    ? (TASK_STATUS_META[displayTask.status] ?? {
        label: displayTask.status,
        tone: "muted" as const,
      })
    : null;

  const isRunning = Boolean(
    task &&
      (task.status === "running" ||
        task.status === "queued" ||
        task.status === "waiting_user"),
  );
  const canResume = Boolean(
    task &&
      (task.status === "interrupted" ||
        task.status === "failed" ||
        task.status === "cancelled"),
  );

  const isWaitingApproval = Boolean(task?.status === "waiting_user" && pending);
  const isActivelyRunning = Boolean(
    task && (task.status === "running" || task.status === "queued"),
  );

  const displaySteps = activeTaskDetail
    ? activeTaskDetail.steps.map((st, idx, arr) => ({
        id: st.id,
        stepType: st.stepType,
        inProgress: isActivelyRunning && idx === arr.length - 1,
        isSteer: st.stepType === "steer",
        timeLabel: st.createdAt ? stepClockFormat.format(new Date(st.createdAt)) : "",
        text: formatStepText(st.stepType, st.payload),
      }))
    : [];

  const diffArtifact = activeTaskDetail
    ? activeTaskDetail.artifacts.find((a) => a.kind === "git_diff") ?? null
    : null;
  const liveDiffText =
    diffArtifact && typeof diffArtifact.meta.diffText === "string"
      ? diffArtifact.meta.diffText
      : null;
  const allDiffLines = liveDiffText ? parseDiffLines(liveDiffText) : [];
  const diffTruncatedCount =
    !showFullDiff && allDiffLines.length > DIFF_PREVIEW_LIMIT
      ? allDiffLines.length - DIFF_PREVIEW_LIMIT
      : 0;
  const diffLines = showFullDiff
    ? allDiffLines
    : allDiffLines.slice(0, DIFF_PREVIEW_LIMIT);

  const submitSteer = async () => {
    if (
      !steerText.trim() ||
      !isRunning ||
      !activeTaskId ||
      sending ||
      offline ||
      steerText.trim().length > 4000
    )
      return;
    setSending(activeTaskId);
    try {
      if (await addSteerStep(steerText)) clearSteer();
    } finally {
      setSending(null);
    }
  };

  return (
    <Sheet open={open} onOpenChange={setSheetOpen}>
      <SheetContent
        initialFocus={false}
        side="right"
        className="w-full gap-0 bg-popover p-0 sm:max-w-[520px]"
      >
        <SheetHeader className="gap-1.5 px-5 py-4 shadow-[inset_0_-1px_0_var(--border)]">
          {loadingTaskDetail && !displayTask ? (
            <div className="flex flex-col gap-2 pr-8">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-3.5 w-1/2" />
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 pr-8">
                {taskBot && (
                  <Avatar size="sm" className="size-6">
                    <AvatarFallback className="bg-muted text-xs font-semibold text-foreground">
                      {taskBot.avatar}
                    </AvatarFallback>
                  </Avatar>
                )}
                <SheetTitle className="truncate text-base font-semibold">
                  {displayTask ? displayTask.title : "任务详情"}
                </SheetTitle>
                {statusMeta && (
                  <Badge
                    variant="secondary"
                    className={cn(
                      "h-5 shrink-0 gap-1 rounded-md px-2 text-xs font-medium",
                      statusMeta.tone === "success"
                        ? "bg-success/10 text-success-foreground"
                        : statusMeta.tone === "warning"
                          ? "bg-warning/15 text-warning-foreground"
                          : statusMeta.tone === "destructive"
                            ? "bg-destructive/10 text-destructive-foreground"
                            : statusMeta.tone === "info"
                              ? "bg-info/10 text-info-foreground"
                              : "bg-muted text-muted-foreground",
                    )}
                  >
                    <StatusDot tone={statusMeta.tone} />
                    <span>{statusMeta.label}</span>
                  </Badge>
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <SheetDescription className="select-text truncate text-xs text-muted-foreground">
                  {displayTask
                    ? [
                        taskBot?.name ?? "专业成员",
                        taskBot?.executorKind && isExternalAgentExecutor(taskBot.executorKind)
                          ? `${EXECUTOR_DISPLAY_NAMES[taskBot.executorKind].shortLabel}（本机额度）`
                          : null,
                        displayTask.progressText || "后台隔离上下文执行轨迹",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : "查看后台任务的执行步骤与产出"}
                </SheetDescription>
                {task && (
                  <div className="flex items-center gap-1.5">
                    {isRunning && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 px-2.5 text-xs"
                        disabled={offline}
                        onClick={() => setCancelId(activeTaskId)}
                      >
                        <SquareIcon className="size-3" />
                        <span>取消任务</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
          {loadingTaskDetail ? (
            <div className="flex flex-col gap-3 py-2">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="mt-3 h-28 w-full rounded-xl" />
            </div>
          ) : taskDetailError || !activeTaskDetail ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl bg-surface px-4 py-10 text-center">
              <AlertCircleIcon className="size-6 text-muted-foreground" />
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium text-foreground">
                  {taskDetailError ? "未能加载任务详情" : "暂无可展示的任务详情"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {taskDetailError ?? "该任务可能已被移除或后台服务暂未返回数据。"}
                </p>
              </div>
              {activeTaskId && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5 text-xs"
                  onClick={() => openTaskSheet(activeTaskId)}
                >
                  <RotateCwIcon className="size-3.5" />
                  <span>重新加载</span>
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Execution Steps */}
              <div className="flex flex-col gap-2.5">
                <div className="text-xs font-semibold text-muted-foreground">
                  执行轨迹
                </div>
                <div className="flex flex-col gap-2">
                  {displaySteps.length === 0 ? (
                    <div className="text-xs text-muted-foreground/75">
                      {isRunning
                        ? "正在初始化隔离执行环境…"
                        : "该任务暂无记录执行步骤。"}
                    </div>
                  ) : (
                    displaySteps.map((step) => (
                      <div
                        key={step.id}
                        className="flex items-start gap-2.5 text-sm leading-relaxed"
                      >
                        {step.inProgress ? (
                          <Spinner className="mt-1.5 size-3.5 shrink-0 text-info-foreground" />
                        ) : (
                          <StatusDot
                            tone={step.isSteer ? "warning" : "success"}
                            className="mt-2 shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <span
                            className={cn(
                              "select-text break-words",
                              step.inProgress || step.isSteer
                                ? "font-medium text-foreground"
                                : "font-normal text-muted-foreground",
                            )}
                          >
                            {step.text}
                          </span>
                        </div>
                        {step.timeLabel && (
                          <span className="mt-0.5 shrink-0 font-mono text-xs text-muted-foreground/75 tabular-nums">
                            {step.timeLabel}
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {task?.resultSummary && (
                <div className="flex flex-col gap-1.5 rounded-xl bg-surface p-3.5">
                  <div className="text-xs font-semibold text-muted-foreground">
                    执行总结
                  </div>
                  <MarkdownContent
                    content={task.resultSummary}
                    className="text-sm leading-relaxed"
                  />
                </div>
              )}

              {task?.errorText && (
                <div className="select-text rounded-xl bg-destructive/10 p-3.5 text-xs leading-relaxed text-destructive-foreground">
                  {task.errorText}
                </div>
              )}

              {/* Code Diff powered by shadcn CodeBlock */}
              {diffLines.length > 0 && diffArtifact && liveDiffText && (
                <div className="flex flex-col gap-2.5">
                  <div className="text-xs font-semibold text-muted-foreground">
                    代码变更
                  </div>
                  <CodeBlock size="sm" className="rounded-lg bg-background">
                    <CodeBlockHeader className="bg-surface px-3 py-2">
                      <CodeBlockTitle className="font-mono text-xs font-normal text-muted-foreground">
                        {diffArtifact.title}
                      </CodeBlockTitle>
                      {(typeof diffArtifact.meta.diffAdd === "number" ||
                        typeof diffArtifact.meta.diffDel === "number") && (
                        <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium tabular-nums">
                          {typeof diffArtifact.meta.diffAdd === "number" && (
                            <span className="text-success-foreground">
                              +{diffArtifact.meta.diffAdd}
                            </span>
                          )}
                          {typeof diffArtifact.meta.diffDel === "number" && (
                            <span className="text-destructive-foreground">
                              -{diffArtifact.meta.diffDel}
                            </span>
                          )}
                        </span>
                      )}
                      <CodeBlockActions className="static m-0 opacity-100">
                        <CodeBlockCopyButton value={liveDiffText} />
                      </CodeBlockActions>
                    </CodeBlockHeader>
                    <CodeBlockContent className="py-2 text-xs leading-relaxed">
                      {diffLines.map((line, idx) => (
                        <CodeBlockLine key={idx} variant={line.variant ?? "default"}>
                          {line.text}
                        </CodeBlockLine>
                      ))}
                    </CodeBlockContent>
                    {diffTruncatedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowFullDiff(true)}
                        className="flex w-full items-center justify-center gap-1.5 border-t border-border bg-surface px-3 py-2 text-xs font-medium text-info-foreground transition-colors hover:bg-muted"
                      >
                        <ChevronDownIcon className="size-3.5" />
                        <span>还有 {diffTruncatedCount} 行变更未展开 · 显示全部</span>
                      </button>
                    )}
                  </CodeBlock>
                </div>
              )}
            </>
          )}
        </div>

        <ConfirmDialog
          open={!!cancelId && cancelId === activeTaskId}
          onOpenChange={(open) => {
            if (!open) setCancelId(null);
          }}
          title="取消这项任务？"
          description={`将停止「${task?.title}」，已完成的操作不会撤销。`}
          confirmLabel="取消任务"
          cancelLabel="继续执行"
          onConfirm={cancelActiveTask}
        />
        {pending && (
          <div className="flex items-center justify-between gap-2 border-t border-border bg-warning/10 px-4 py-3 text-warning-foreground">
            <span className="min-w-0 text-xs wrap-anywhere">
              <strong className="font-medium">等待你的拍板：</strong>
              {pending.shortTitle}
            </span>
            <Button
              size="sm"
              className="h-7 shrink-0 rounded-lg px-3 text-xs"
              onClick={() => {
                setSheetOpen(false);
                jump("card-" + pending.id, { clearTopic: true });
              }}
            >
              前往拍板确认
            </Button>
          </div>
        )}
        {!isRunning && task && steerText && (
          <div className="px-4 py-2 text-xs">
            <label>
              未提交的补充要求，可复制后继续使用
              <Input readOnly value={steerText} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <Button size="xs" variant="ghost" onClick={clearSteer}>
              清除草稿
            </Button>
          </div>
        )}
        {isRunning && !isWaitingApproval ? (
          <SheetFooter className="flex-row items-center gap-2 bg-surface px-4 py-3 shadow-[inset_0_1px_0_var(--border)]">
            <Input
              value={steerText}
              disabled={!!sending}
              aria-label={"给任务补充要求：" + task?.title}
              onChange={(e) => setSteerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submitSteer();
                }
              }}
              placeholder="给运行中的任务补充要求…"
              className="h-8 flex-1 rounded-lg bg-background text-sm"
            />
            <Button
              size="sm"
              disabled={offline || !!sending || !steerText.trim() || steerText.trim().length > 4000}
              className="h-8 rounded-lg px-3 text-xs"
              onClick={submitSteer}
            >
              {steerText.trim().length > 4000
                ? "最多 4000 字"
                : offline
                  ? "等待重连"
                  : sending
                    ? "提交中…"
                    : "发送"}
            </Button>
          </SheetFooter>
        ) : !isWaitingApproval ? (
          <SheetFooter className="flex-row items-center justify-between gap-2 bg-surface px-4 py-3 text-xs text-muted-foreground shadow-[inset_0_1px_0_var(--border)]">
            <span>
              任务状态：{statusMeta?.label ?? "未加载"}
              {canResume && " · 恢复后可能重新执行部分步骤"}
            </span>
            {canResume && (
              <Button
                size="sm"
                className="h-7 gap-1 rounded-lg px-2.5 text-xs"
                disabled={offline || resuming}
                onClick={async () => {
                  setResuming(true);
                  try {
                    await resumeActiveTask();
                  } finally {
                    setResuming(false);
                  }
                }}
              >
                <PlayIcon className="size-3" />
                <span>{resuming ? "恢复中…" : "恢复任务"}</span>
              </Button>
            )}
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
