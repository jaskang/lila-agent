import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileDiffIcon,
  HelpCircleIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  useWorkspaceStore,
  type PendingItem,
  type Tone,
} from "@/store/workspace-store";

interface ActionCardProps {
  item: PendingItem;
  submitting?: boolean;
  highlighted?: boolean;
  onDraftChange: (draft: string) => void;
  onPrTitleChange: (title: string) => void;
  onOpenDiff: () => void;
  onResolve: (
    decision: "approved" | "rejected" | "answered",
    extra?: { answer?: string; note?: string },
  ) => void;
}

export function ActionCard({
  item,
  submitting = false,
  highlighted = false,
  onDraftChange,
  onPrTitleChange,
  onOpenDiff,
  onResolve,
}: ActionCardProps) {
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const resolved = item.status !== "pending";
  const isPr = item.kind === "pr";
  const isCommand = item.kind === "command";
  const isQuestion = item.kind === "question";

  const [commandNote, setCommandNote] = useState("");
  const [answerText, setAnswerText] = useState("");
  const [expanded, setExpanded] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = draftRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(240, Math.max(60, el.scrollHeight))}px`;
  }, [item.draft, expanded]);

  // Resolve sender identity (account displayName) for outbound actions
  const senderIdentity = (() => {
    if (isQuestion || isCommand) return null;
    if (item.accountDisplayName) return item.accountDisplayName;
    if (item.accountId) {
      const matched = connectorAccounts.find((a) => a.id === item.accountId);
      if (matched) return matched.displayName;
    }
    if (item.connectorId) {
      const matched = connectorAccounts.find(
        (a) => a.connectorId === item.connectorId && a.authState === "connected",
      );
      if (matched) return matched.displayName;
    }
    return null;
  })();

  const dotTone: Tone =
    item.status === "approved"
      ? "success"
      : item.status === "rejected"
        ? "muted"
        : isCommand
          ? "destructive"
          : "warning";

  const statusLabel =
    item.status === "approved"
      ? isPr
        ? "已创建 PR"
        : isCommand
          ? "已批准执行"
          : isQuestion
            ? "已回复"
            : "已发送"
      : item.status === "rejected"
        ? isQuestion
          ? "暂未回答"
          : "已驳回"
        : isQuestion
          ? "待回答"
          : isCommand
            ? "高风险确认"
            : "待确认";

  const resolvedTime = item.createdAt
    ? new Date(item.createdAt).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "";
  const disabled = resolved || submitting;

  // Resolved cards collapse into a compact 1-line summary (click to inspect details)
  if (resolved && !expanded) {
    return (
      <div
        id={`card-${item.id}`}
        className={cn(
          "flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-xs ring-1 ring-border/70 transition-colors hover:bg-muted/60",
          highlighted && "lila-arrive-highlight",
        )}
      >
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span
            className={cn(
              "inline-flex size-5 shrink-0 items-center justify-center rounded-md",
              item.status === "approved"
                ? "bg-success/10 text-success-foreground"
                : "bg-muted text-muted-foreground",
            )}
          >
            {item.status === "approved" ? (
              <CheckIcon className="size-3" />
            ) : (
              <XIcon className="size-3" />
            )}
          </span>
          <span className="shrink-0 font-medium text-foreground">{statusLabel}</span>
          <span className="min-w-0 truncate text-muted-foreground">
            {item.title}
            {item.target ? ` · ${item.target}` : ""}
          </span>
          {resolvedTime && (
            <span className="shrink-0 text-muted-foreground/75 tabular-nums">
              {resolvedTime}
            </span>
          )}
        </button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground"
          onClick={() => setExpanded(true)}
        >
          <span>查看详情</span>
          <ChevronDownIcon className="size-3.5" />
        </Button>
      </div>
    );
  }

  return (
    <div
      id={`card-${item.id}`}
      className={cn(
        "flex flex-col rounded-2xl bg-surface p-1.5 transition-opacity duration-150",
        isCommand && !resolved && "ring-1 ring-destructive/25",
        resolved && "opacity-80",
        highlighted && "lila-arrive-highlight",
      )}
    >
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2.5 px-2 pt-1 pb-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            title={item.channel}
            className={cn(
              "inline-flex size-6 shrink-0 items-center justify-center rounded-md",
              isCommand
                ? "bg-destructive/10 text-destructive-foreground"
                : isQuestion
                  ? "bg-info/10 text-info-foreground"
                  : item.icon === "whatsapp"
                    ? "bg-success/10 text-success-foreground"
                    : "bg-background text-foreground ring-1 ring-border",
            )}
          >
            {isQuestion ? (
              <HelpCircleIcon className="size-3.5" />
            ) : isCommand ? (
              <TerminalIcon className="size-3.5" />
            ) : (
              <ChannelGlyph icon={item.icon} />
            )}
          </span>
          <span className="text-sm font-semibold tracking-tight text-foreground">
            {item.title}
          </span>
          {isPr && item.branch && item.baseBranch ? (
            <span className="inline-flex h-5 items-center rounded-sm bg-background px-1.5 font-mono text-xs text-muted-foreground ring-1 ring-border">
              {item.branch} → {item.baseBranch}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {senderIdentity ? `以 ${senderIdentity} 发送 · ${item.target}` : item.target}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 text-xs font-medium",
              isCommand && !resolved
                ? "text-destructive-foreground"
                : "text-muted-foreground",
            )}
          >
            <StatusDot tone={dotTone} />
            <span>{submitting ? "处理中…" : statusLabel}</span>
          </span>
          {resolved && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground"
              onClick={() => setExpanded(false)}
            >
              收起
            </Button>
          )}
        </div>
      </div>

      {/* Pure Inset Surface */}
      <div className="overflow-hidden rounded-xl bg-background ring-1 ring-border shadow-2xs transition-shadow focus-within:ring-2 focus-within:ring-ring/50">
        {isPr ? (
          <>
            <div className="px-3.5 pt-2.5 pb-1">
              <input
                type="text"
                value={item.prTitle ?? ""}
                disabled={disabled}
                onChange={(e) => onPrTitleChange(e.target.value)}
                aria-label="Pull Request 标题"
                className="w-full border-0 bg-transparent text-sm font-semibold tracking-tight text-foreground outline-none disabled:opacity-75"
              />
            </div>
            <textarea
              ref={draftRef}
              rows={2}
              value={item.draft}
              disabled={disabled}
              onChange={(e) => onDraftChange(e.target.value)}
              aria-label="Pull Request 说明"
              className="block w-full resize-none border-0 bg-transparent px-3.5 pt-0.5 pb-2.5 text-sm leading-relaxed text-muted-foreground outline-none disabled:opacity-75"
            />
            {item.diffFile && (
              <button
                type="button"
                onClick={onOpenDiff}
                className="flex min-h-9 w-full items-center justify-between gap-2.5 border-t border-border bg-surface px-3.5 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <FileDiffIcon className="size-3.5 shrink-0" />
                  <span className="font-mono text-xs text-foreground">
                    {item.diffFile}
                  </span>
                  {item.diffAdd !== undefined && (
                    <span className="font-medium text-success-foreground tabular-nums">
                      +{item.diffAdd}
                    </span>
                  )}
                  {item.diffDel !== undefined && (
                    <span className="font-medium text-destructive-foreground tabular-nums">
                      -{item.diffDel}
                    </span>
                  )}
                  {item.diffTests && <span>· {item.diffTests}</span>}
                </span>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium">
                  查看变更
                  <ChevronRightIcon className="size-3.5" />
                </span>
              </button>
            )}
          </>
        ) : isCommand ? (
          <div className="flex flex-col gap-2.5 px-3.5 py-3">
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs leading-relaxed text-destructive-foreground">
              <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" />
              <span className="select-text">
                {item.workspaceDir
                  ? `将在 ${item.workspaceDir} 执行本地命令，可能会修改文件或改变系统状态。`
                  : "将在本机执行命令，可能会修改文件或改变系统状态，请仔细核对后再批准。"}
              </span>
            </div>
            {item.draft && (
              <p className="select-text text-sm leading-relaxed text-foreground">
                {item.draft}
              </p>
            )}
            {item.command && (
              <pre className="select-text overflow-x-auto rounded-md bg-surface px-3 py-2 font-mono text-xs leading-relaxed text-foreground ring-1 ring-border">
                <code>$ {item.command}</code>
              </pre>
            )}
            {!resolved && (
              <Input
                value={commandNote}
                disabled={disabled}
                onChange={(e) => setCommandNote(e.target.value)}
                placeholder="可选：补充批准条件或驳回原因…"
                className="h-8 rounded-md bg-surface text-xs"
              />
            )}
          </div>
        ) : isQuestion ? (
          <div className="flex flex-col gap-2.5 px-3.5 py-3">
            <p className="select-text whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {item.draft}
            </p>
            {!resolved && item.options && item.options.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {item.options.map((opt) => (
                  <Button
                    key={opt}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={disabled}
                    className="h-7 rounded-lg px-2.5 text-xs"
                    onClick={() => onResolve("answered", { answer: opt })}
                  >
                    {opt}
                  </Button>
                ))}
              </div>
            )}
            {!resolved && (
              <Input
                value={answerText}
                disabled={disabled}
                onChange={(e) => setAnswerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && answerText.trim()) {
                    e.preventDefault();
                    onResolve("answered", { answer: answerText.trim() });
                  }
                }}
                placeholder="输入你的回复或拍板结论…"
                className="h-8 rounded-md bg-surface text-sm"
              />
            )}
          </div>
        ) : (
          <textarea
            ref={draftRef}
            rows={2}
            value={item.draft}
            disabled={disabled}
            onChange={(e) => onDraftChange(e.target.value)}
            aria-label="消息草稿"
            className="block w-full resize-none overflow-y-auto border-0 bg-transparent px-3.5 py-3 text-sm leading-relaxed text-foreground outline-none disabled:opacity-75"
          />
        )}
      </div>

      {/* Seamless Action Footer */}
      {!resolved && (
        <div className="flex items-center justify-between gap-2.5 pt-2 pr-1 pb-0.5 pl-2">
          <span className="text-xs text-muted-foreground">
            {item.warning}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {isQuestion ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  className="h-7 px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => onResolve("rejected")}
                >
                  暂不回答
                </Button>
                <Button
                  size="sm"
                  disabled={disabled || !answerText.trim()}
                  className="h-7 gap-1.5 rounded-lg px-3 text-xs font-medium"
                  onClick={() =>
                    onResolve("answered", { answer: answerText.trim() })
                  }
                >
                  {submitting && <Spinner className="size-3" />}
                  <span>提交回复</span>
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  className="h-7 px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() =>
                    onResolve(
                      "rejected",
                      commandNote.trim() ? { note: commandNote.trim() } : undefined,
                    )
                  }
                >
                  驳回
                </Button>
                <Button
                  variant={isCommand ? "destructive" : "default"}
                  size="sm"
                  disabled={disabled}
                  className="h-7 gap-1.5 rounded-lg px-3 text-xs font-medium"
                  onClick={() =>
                    onResolve(
                      "approved",
                      commandNote.trim() ? { note: commandNote.trim() } : undefined,
                    )
                  }
                >
                  {submitting && <Spinner className="size-3" />}
                  <span>
                    {isPr ? "推送并创建 PR" : isCommand ? "确认执行命令" : "确认发送"}
                  </span>
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
