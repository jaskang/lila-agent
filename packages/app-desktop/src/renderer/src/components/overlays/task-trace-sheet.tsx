import { PlayIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
import { StatusDot } from "@/components/icons/brand-icons";
import { MarkdownContent } from "@/components/chat/markdown-content";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { TASK_STATUS_META } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

const DEMO_DIFF_LINES: {
  variant?: "added" | "removed";
  text: string;
}[] = [
  { text: "export async function refreshSession(token: string) {" },
  { variant: "removed", text: "  if (isRefreshing) return null;" },
  { variant: "added", text: "  if (inflightRefresh) return inflightRefresh;" },
  { variant: "added", text: "  inflightRefresh = requestNewToken(token)" },
  { variant: "added", text: "    .finally(() => { inflightRefresh = null; });" },
  { text: "  const next = await inflightRefresh;" },
  { variant: "removed", text: '  cache.set("session", next, 300);' },
  { variant: "added", text: '  cache.set("session", next, next.expiresIn - 60);' },
  { text: "  return next;" },
  { text: "}" },
];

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

export function TaskTraceSheet() {
  const space = useActiveSpace();
  const open = useWorkspaceStore((s) => s.sheetOpen);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const demoSteps = useWorkspaceStore((s) => s.drawerSteps);
  const activeTaskDetail = useWorkspaceStore((s) => s.activeTaskDetail);
  const loadingTaskDetail = useWorkspaceStore((s) => s.loadingTaskDetail);
  const setSheetOpen = useWorkspaceStore((s) => s.setSheetOpen);
  const addSteerStep = useWorkspaceStore((s) => s.addSteerStep);
  const cancelActiveTask = useWorkspaceStore((s) => s.cancelActiveTask);
  const resumeActiveTask = useWorkspaceStore((s) => s.resumeActiveTask);

  const [steerText, setSteerText] = useState("");

  const isLiveTask = coreStatus === "connected" && activeTaskDetail !== null;
  const task = activeTaskDetail?.task ?? null;
  const taskBot = task
    ? space.bots.find((b) => b.id === task.botId)
    : space.bots.find((b) => b.roleKey === "engineer");

  const statusMeta = task
    ? (TASK_STATUS_META[task.status] ?? { label: task.status, tone: "muted" as const })
    : null;

  const isRunning =
    !isLiveTask ||
    task?.status === "running" ||
    task?.status === "queued" ||
    task?.status === "waiting_user";
  const canResume =
    task?.status === "interrupted" ||
    task?.status === "failed" ||
    task?.status === "cancelled";

  const displaySteps = isLiveTask
    ? activeTaskDetail.steps.map((st) => ({
        done: st.stepType !== "steer",
        text:
          typeof st.payload.summary === "string"
            ? st.payload.summary
            : st.stepType,
      }))
    : demoSteps;

  const diffArtifact = isLiveTask
    ? activeTaskDetail.artifacts.find((a) => a.kind === "git_diff")
    : null;
  const liveDiffText =
    diffArtifact && typeof diffArtifact.meta.diffText === "string"
      ? diffArtifact.meta.diffText
      : null;
  const diffLines = liveDiffText
    ? parseDiffLines(liveDiffText)
    : isLiveTask
      ? []
      : DEMO_DIFF_LINES;
  const diffCopyText = liveDiffText
    ? liveDiffText
    : DEMO_DIFF_LINES.map((l) =>
        l.variant === "added"
          ? `+ ${l.text}`
          : l.variant === "removed"
            ? `- ${l.text}`
            : `  ${l.text}`,
      ).join("\n");

  const submitSteer = () => {
    if (!steerText.trim()) return;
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
          <div className="flex items-center gap-2 pr-8">
            <Avatar size="sm" className="size-[22px]">
              <AvatarFallback className="bg-muted text-[11px] font-semibold text-foreground">
                {taskBot?.avatar ?? "工"}
              </AvatarFallback>
            </Avatar>
            <SheetTitle className="truncate text-sm font-semibold">
              {task ? task.title : "修复商城登录态刷新超时 Bug"}
            </SheetTitle>
            {statusMeta && (
              <Badge
                variant="secondary"
                className={cn(
                  "h-5 shrink-0 gap-1 rounded-md px-2 text-[11px] font-medium",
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
              {task
                ? `${taskBot?.name ?? "成员"} · ${task.progressText || "后台隔离上下文执行轨迹"}`
                : "工程师 · ~/code/commerce-app"}
            </SheetDescription>
            {isLiveTask && (
              <div className="flex items-center gap-1.5">
                {isRunning && (
                  <Button
                    size="xs"
                    variant="outline"
                    className="h-6 gap-1 rounded-md px-2 text-[11px]"
                    onClick={cancelActiveTask}
                  >
                    <SquareIcon className="size-3" />
                    <span>取消</span>
                  </Button>
                )}
                {canResume && (
                  <Button
                    size="xs"
                    className="h-6 gap-1 rounded-md px-2 text-[11px]"
                    onClick={resumeActiveTask}
                  >
                    <PlayIcon className="size-3" />
                    <span>恢复继续</span>
                  </Button>
                )}
              </div>
            )}
          </div>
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
                      正在初始化隔离执行环境…
                    </div>
                  ) : (
                    displaySteps.map((step, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2.5 text-[13px] leading-[1.55]"
                      >
                        <StatusDot
                          tone={step.done ? "success" : "warning"}
                          className="mt-[7px]"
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
                    className="text-[13px] leading-relaxed"
                  />
                </div>
              )}

              {task?.errorText && (
                <div className="select-text rounded-xl bg-destructive/10 p-3.5 text-xs text-destructive-foreground">
                  {task.errorText}
                </div>
              )}

              {/* Code Diff powered by shadcn CodeBlock */}
              {diffLines.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <div className="text-xs font-semibold text-muted-foreground">
                    代码变更
                  </div>
                  <CodeBlock size="sm" className="rounded-lg bg-background">
                    <CodeBlockHeader className="bg-surface px-3 py-2">
                      <CodeBlockTitle className="font-mono text-[11.5px] font-normal text-muted-foreground">
                        {diffArtifact?.title ?? "src/auth/token-refresh.ts"}
                      </CodeBlockTitle>
                      <span className="ml-auto inline-flex items-center gap-1.5 text-[11.5px] font-medium tabular-nums">
                        <span className="text-success-foreground">
                          +
                          {typeof diffArtifact?.meta.diffAdd === "number"
                            ? diffArtifact.meta.diffAdd
                            : 4}
                        </span>
                        <span className="text-destructive-foreground">
                          -
                          {typeof diffArtifact?.meta.diffDel === "number"
                            ? diffArtifact.meta.diffDel
                            : 2}
                        </span>
                      </span>
                      <CodeBlockActions className="static m-0 opacity-100">
                        <CodeBlockCopyButton value={diffCopyText} />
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
              className="h-8 flex-1 rounded-lg bg-background text-[13px]"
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
              任务状态：{statusMeta?.label ?? "已结束"}
            </span>
            {canResume && (
              <Button
                size="xs"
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
