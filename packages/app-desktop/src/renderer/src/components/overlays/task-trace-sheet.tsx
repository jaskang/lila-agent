import { AlertCircleIcon, PlayIcon, RotateCwIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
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
import { TASK_STATUS_META } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

const STEP_TYPE_LABELS: Record<string, string> = {
  thought: "分析思考中",
  tool_call: "调用工具",
  tool_result: "获取工具结果",
  steer: "收到补充指令",
  artifact: "生成任务产出",
};

function parseDiffLines(
  diffText: string,
): Array<{ variant?: "added" | "removed"; text: string }> {
  return diffText
    .split("\n")
    .slice(0, 160)
    .map((line) => {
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

  const [steerText, setSteerText] = useState("");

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

  const displaySteps = activeTaskDetail
    ? activeTaskDetail.steps.map((st) => ({
        id: st.id,
        done: st.stepType !== "steer",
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
  const diffLines = liveDiffText ? parseDiffLines(liveDiffText) : [];

  const submitSteer = () => {
    if (!steerText.trim() || !isRunning) return;
    addSteerStep(steerText);
    setSteerText("");
  };

  return (
    <Sheet open={open} onOpenChange={setSheetOpen}>
      <SheetContent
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
                    ? `${taskBot?.name ?? "专业成员"} · ${displayTask.progressText || "后台隔离上下文执行轨迹"}`
                    : "查看后台任务的执行步骤与产出"}
                </SheetDescription>
                {task && (
                  <div className="flex items-center gap-1.5">
                    {isRunning && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 px-2.5 text-xs"
                        onClick={cancelActiveTask}
                      >
                        <SquareIcon className="size-3" />
                        <span>取消</span>
                      </Button>
                    )}
                    {canResume && (
                      <Button
                        size="sm"
                        className="h-7 gap-1 px-2.5 text-xs"
                        onClick={resumeActiveTask}
                      >
                        <PlayIcon className="size-3" />
                        <span>恢复继续</span>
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
                        <StatusDot
                          tone={step.done ? "success" : "warning"}
                          className="mt-2"
                        />
                        <span
                          className={cn(
                            "select-text break-words",
                            step.done
                              ? "font-normal text-muted-foreground"
                              : "font-medium text-foreground",
                          )}
                        >
                          {step.text}
                        </span>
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
                  </CodeBlock>
                </div>
              )}
            </>
          )}
        </div>

        {isRunning ? (
          <SheetFooter className="flex-row items-center gap-2 bg-surface px-4 py-3 shadow-[inset_0_1px_0_var(--border)]">
            <Input
              value={steerText}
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
              disabled={!steerText.trim()}
              className="h-8 rounded-lg px-3 text-xs"
              onClick={submitSteer}
            >
              发送
            </Button>
          </SheetFooter>
        ) : (
          <SheetFooter className="flex-row items-center justify-between gap-2 bg-surface px-4 py-3 text-xs text-muted-foreground shadow-[inset_0_1px_0_var(--border)]">
            <span>
              任务状态：{statusMeta?.label ?? "未加载"}
            </span>
            {canResume && (
              <Button
                size="sm"
                className="h-7 gap-1 rounded-lg px-2.5 text-xs"
                onClick={resumeActiveTask}
              >
                <PlayIcon className="size-3" />
                <span>恢复继续执行</span>
              </Button>
            )}
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
