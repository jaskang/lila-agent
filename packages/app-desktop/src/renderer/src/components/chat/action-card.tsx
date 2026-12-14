import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ExternalLinkIcon,
  FileDiffIcon,
  HelpCircleIcon,
  MessageSquareIcon,
  RotateCwIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { SHORTCUTS } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { resolveSuccessLabel } from "@/store/pending-mapper";
import {
  isDesktopOffline,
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
  onFieldChange?: (fieldKey: string, value: string) => void;
  onOpenDiff: () => void;
  onRetryFailed?: () => void;
  onResolve: (
    decision: "approved" | "rejected" | "answered",
    extra?: { answer?: string; note?: string },
  ) => void;
}

function isSingleLineField(fieldKey?: string, label?: string): boolean {
  if (fieldKey && /^(title|subject|name|to|cc|repo|dueOn|head|base)$/i.test(fieldKey)) {
    return true;
  }
  if (label && /标题|主题|收件人|名称|日期/.test(label)) {
    return true;
  }
  return false;
}

function openExternalUrl(url: string): void {
  if (window.lila?.openExternal) {
    void window.lila.openExternal(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export function ActionCard({
  item,
  submitting = false,
  highlighted = false,
  onDraftChange,
  onPrTitleChange,
  onFieldChange,
  onOpenDiff,
  onRetryFailed,
  onResolve,
}: ActionCardProps) {
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const resolved = item.status !== "pending";
  const isExecuting =
    item.status === "approved" && item.executionStatus === "executing";
  const isExecutionFailed =
    item.status === "approved" && item.executionStatus === "failed";
  const isPr = item.kind === "pr";
  const isCommand = item.kind === "command";
  const isQuestion = item.kind === "question";
  const hasStructuredFields = Boolean(
    !isCommand && !isQuestion && item.fields && item.fields.length > 0,
  );

  const showsBranch =
    item.branch &&
    item.baseBranch &&
    item.fields?.some(
      (field) =>
        !field.editable &&
        field.value.includes(item.branch!) &&
        field.value.includes(item.baseBranch!),
    );
  const [commandNote, setCommandNote] = useState("");
  const [showRejectNote, setShowRejectNote] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [answerText, setAnswerText] = useState("");
  const [expanded, setExpanded] = useState(isExecutionFailed);
  const draftRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (isExecutionFailed) setExpanded(true);
  }, [isExecutionFailed]);

  useEffect(() => {
    const el = draftRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(240, Math.max(60, el.scrollHeight))}px`;
  }, [item.draft, expanded]);

  // Only show sender identity when the user has multiple accounts for the same connector
  const hasMultipleAccountsForConnector = Boolean(
    item.connectorId &&
      connectorAccounts.filter((a) => a.connectorId === item.connectorId).length > 1,
  );
  const cleanSenderIdentity = (() => {
    if (isQuestion || isCommand || !hasMultipleAccountsForConnector) return null;
    const raw =
      item.accountDisplayName ||
      (item.accountId
        ? connectorAccounts.find((a) => a.id === item.accountId)?.displayName
        : undefined) ||
      (item.connectorId
        ? connectorAccounts.find(
            (a) => a.connectorId === item.connectorId && a.authState === "connected",
          )?.displayName
        : undefined) ||
      null;
    if (!raw) return null;
    return raw.replace(/^(?:WhatsApp|Email|GitHub|Asana)\s*·\s*/i, "").trim() || raw;
  })();

  const headerSubtitle =
    isQuestion || isCommand
      ? item.target || null
      : item.connectorId
        ? cleanSenderIdentity
          ? `通过 ${cleanSenderIdentity}`
          : null
        : item.target || null;

  const dotTone: Tone = isExecuting
    ? "info"
    : isExecutionFailed
      ? "destructive"
      : item.status === "approved"
        ? "success"
        : item.status === "rejected"
          ? "muted"
          : isCommand
            ? "destructive"
            : "warning";

  const statusLabel = isExecuting
    ? "已批准，正在提交…"
    : isExecutionFailed
      ? "提交失败"
      : item.status === "approved"
        ? item.executionStatus === "succeeded" || isQuestion ? resolveSuccessLabel(item) : "已批准"
        : item.status === "rejected"
          ? isQuestion
            ? "暂未回答"
            : "已驳回"
          : isQuestion
            ? "待回答"
            : isCommand
              ? "高风险确认"
              : "待确认";

  const receiptTime = item.executionTime ?? item.createdAt;
  const resolvedTime = receiptTime
    ? (item.executionTime ? "执行更新于 " : "发起于 ") +
      new Date(receiptTime).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "";
  const disabled = resolved || submitting;
  const offline = useWorkspaceStore(isDesktopOffline);
  const cannotSubmit = disabled || offline;

  const getFieldValue = (fieldKey: string | undefined, fallback: string) =>
    fieldKey ? (item.fieldEdits?.[fieldKey] ?? fallback) : fallback;

  const handleStructuredFieldChange = (fieldKey: string, value: string) => {
    if (onFieldChange) {
      onFieldChange(fieldKey, value);
    } else if (fieldKey === "title") {
      onPrTitleChange(value);
    } else {
      onDraftChange(value);
    }
  };

  const handleShortcutSubmit = (e: React.KeyboardEvent) => {
    if (
      !cannotSubmit &&
      !isQuestion &&
      (e.metaKey || e.ctrlKey) &&
      e.key === "Enter" &&
      !e.nativeEvent.isComposing
    ) {
      e.preventDefault();
      onResolve(
        "approved",
        commandNote.trim() ? { note: commandNote.trim() } : undefined,
      );
    }
  };

  // Resolved cards render a lightweight read-only record (collapsed 1-line or expanded detail panel)
  if (resolved) {
    return (
      <div
        tabIndex={-1}
        aria-label={item.title}
        id={`card-${item.id}`}
        className={cn(
          "rounded-xl bg-surface text-xs ring-1 transition-colors",
          isExecutionFailed
            ? "ring-destructive/40"
            : isExecuting
              ? "ring-info/40"
              : "ring-border/70",
          !expanded && "hover:bg-muted/60",
          highlighted && "lila-arrive-highlight",
        )}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span
              className={cn(
                "inline-flex size-5 shrink-0 items-center justify-center rounded-md",
                isExecuting
                  ? "bg-info/10 text-info-foreground"
                  : isExecutionFailed
                    ? "bg-destructive/10 text-destructive-foreground"
                    : item.status === "approved"
                      ? "bg-success/10 text-success-foreground"
                      : "bg-muted text-muted-foreground",
              )}
            >
              {isExecuting ? (
                <Spinner className="size-3" />
              ) : isExecutionFailed ? (
                <AlertCircleIcon className="size-3" />
              ) : item.status === "approved" ? (
                <CheckIcon className="size-3" />
              ) : (
                <XIcon className="size-3" />
              )}
            </span>
            <span
              className={cn(
                "shrink-0 font-medium",
                isExecutionFailed
                  ? "text-destructive-foreground"
                  : isExecuting
                    ? "text-info-foreground"
                    : "text-foreground",
              )}
            >
              {statusLabel}
            </span>
            <span className="min-w-0 truncate text-muted-foreground">
              {item.title}
              {!item.connectorId && item.target
                ? ` · ${item.target}`
                : cleanSenderIdentity
                  ? ` · ${cleanSenderIdentity}`
                  : ""}
            </span>
            {resolvedTime && (
              <span className="shrink-0 text-muted-foreground/75 tabular-nums">
                {resolvedTime}
              </span>
            )}
          </button>
          <div className="flex shrink-0 items-center gap-1">
            {item.receiptUrl && item.executionStatus === "succeeded" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 gap-1 px-2 text-xs text-info-foreground hover:text-info-foreground"
                onClick={() => openExternalUrl(item.receiptUrl!)}
              >
                <span>{item.receiptLabel || "查看结果"}</span>
                <ExternalLinkIcon className="size-3" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground"
              onClick={() => setExpanded((prev) => !prev)}
            >
              <span>{expanded ? "收起" : "详情"}</span>
              {expanded ? (
                <ChevronUpIcon className="size-3.5" />
              ) : (
                <ChevronDownIcon className="size-3.5" />
              )}
            </Button>
          </div>
        </div>

        {expanded && (
          <div className="flex flex-col gap-2.5 border-t border-border/70 px-3 py-2.5">
            {isExecutionFailed && (
              <div className="flex flex-col gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs leading-relaxed text-destructive-foreground">
                <div className="flex items-start gap-2">
                  <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">外部系统提交未成功，请核对后决定是否重新发起</div>
                    {item.executionError && (
                      <div className="mt-0.5 select-text break-words opacity-90">
                        {item.executionError}
                      </div>
                    )}
                  </div>
                </div>
                {onRetryFailed && (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      className="h-7 gap-1.5 rounded-md px-2.5 text-xs"
                      onClick={onRetryFailed}
                    >
                      <RotateCwIcon className="size-3" />
                      <span>修改后重新发起</span>
                    </Button>
                  </div>
                )}
              </div>
            )}

            {hasStructuredFields ? (
              <div className="flex flex-col gap-2">
                {item.fields!.map((field, idx) => {
                  const val = getFieldValue(field.fieldKey, field.value);
                  return (
                    <div key={`${field.label}-${idx}`} className="flex flex-col gap-0.5">
                      <span className="text-xs font-medium text-muted-foreground">
                        {field.label}
                      </span>
                      <p className="select-text whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
                        {val || "（空）"}
                      </p>
                    </div>
                  );
                })}
                {item.diffFile && (
                  <button
                    type="button"
                    onClick={onOpenDiff}
                    className="mt-1 flex min-h-8 w-full items-center justify-between gap-2 rounded-lg bg-background/70 px-2.5 py-1.5 text-left text-xs text-muted-foreground ring-1 ring-border/70 transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <FileDiffIcon className="size-3.5 shrink-0" />
                      <span className="min-w-0 wrap-anywhere font-mono text-xs text-foreground">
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
              </div>
            ) : isPr ? (
              <div className="flex flex-col gap-1.5">
                {item.prTitle && (
                  <p className="select-text text-sm font-semibold tracking-tight text-foreground">
                    {item.prTitle}
                  </p>
                )}
                {item.draft && (
                  <p className="select-text whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
                    {item.draft}
                  </p>
                )}
                {item.diffFile && (
                  <button
                    type="button"
                    onClick={onOpenDiff}
                    className="mt-1 flex min-h-8 w-full items-center justify-between gap-2 rounded-lg bg-background/70 px-2.5 py-1.5 text-left text-xs text-muted-foreground ring-1 ring-border/70 transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <FileDiffIcon className="size-3.5 shrink-0" />
                      <span className="min-w-0 wrap-anywhere font-mono text-xs text-foreground">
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
              </div>
            ) : isCommand ? (
              <div className="flex flex-col gap-2">
                {item.draft && (
                  <p className="select-text whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
                    {item.draft}
                  </p>
                )}
                {item.command && (
                  <pre className="select-text overflow-x-auto rounded-lg bg-background/70 px-3 py-2 font-mono text-xs leading-relaxed text-foreground ring-1 ring-border/70">
                    <code>$ {item.command}</code>
                  </pre>
                )}
              </div>
            ) : (
              <p
                className={cn(
                  "select-text whitespace-pre-wrap break-words text-sm leading-relaxed",
                  item.status === "rejected"
                    ? "text-muted-foreground"
                    : "text-foreground/90",
                )}
              >
                {item.draft}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      tabIndex={-1}
      aria-label={item.title}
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
          <span className="min-w-0 wrap-anywhere text-sm font-semibold tracking-tight text-foreground">
            {isPr && item.branch && item.baseBranch ? "创建 GitHub PR" : item.title}
          </span>
          {isPr && item.branch && item.baseBranch ? (
            !showsBranch && (
              <span className="wrap-anywhere font-mono text-xs">
                {item.branch} → {item.baseBranch}
              </span>
            )
          ) : headerSubtitle ? (
            <span className="text-xs text-muted-foreground">
              {headerSubtitle}
            </span>
          ) : null}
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
        {hasStructuredFields ? (
          <div className="divide-y divide-border/70">
            {item.fields!.some((f) => !f.editable) && (
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 bg-surface/60 px-3.5 py-2.5 text-xs">
                {item.fields!
                  .filter((f) => !f.editable)
                  .map((field, idx) => (
                    <div
                      key={`ro-${field.label}-${idx}`}
                      className="flex min-w-0 items-baseline gap-1.5"
                    >
                      <span className="shrink-0 text-muted-foreground">
                        {field.label}：
                      </span>
                      <span className="select-text break-all font-medium text-foreground">
                        {field.value}
                      </span>
                    </div>
                  ))}
              </div>
            )}

            {item.fields!
              .filter((f) => f.editable)
              .map((field, idx) => {
                const key = field.fieldKey ?? `field-${idx}`;
                const val = getFieldValue(field.fieldKey, field.value);
                const singleLine = isSingleLineField(field.fieldKey, field.label);
                return (
                  <div key={`ed-${key}`} className="flex flex-col gap-1 px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                      <span>{field.label}</span>
                      <span className="text-muted-foreground/75">可编辑</span>
                    </div>
                    {singleLine ? (
                      <input
                        type="text"
                        value={val}
                        disabled={disabled}
                        onKeyDown={handleShortcutSubmit}
                        onChange={(e) =>
                          handleStructuredFieldChange(key, e.target.value)
                        }
                        aria-label={field.label}
                        className="w-full border-0 bg-transparent text-sm font-medium tracking-tight text-foreground outline-none disabled:opacity-75"
                      />
                    ) : (
                      <textarea
                        rows={Math.min(8, Math.max(2, val.split("\n").length))}
                        value={val}
                        disabled={disabled}
                        onKeyDown={handleShortcutSubmit}
                        onChange={(e) =>
                          handleStructuredFieldChange(key, e.target.value)
                        }
                        aria-label={field.label}
                        className={cn(
                          "block max-h-[240px] w-full resize-y border-0 bg-transparent text-sm leading-relaxed text-foreground outline-none disabled:opacity-75",
                          field.fieldKey === "arguments" && "font-mono text-xs",
                        )}
                      />
                    )}
                  </div>
                );
              })}

            {item.diffFile && (
              <button
                type="button"
                onClick={onOpenDiff}
                className="flex min-h-9 w-full items-center justify-between gap-2.5 bg-surface px-3.5 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <FileDiffIcon className="size-3.5 shrink-0" />
                  <span className="min-w-0 max-w-full wrap-anywhere font-mono text-xs text-foreground">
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
          </div>
        ) : isPr ? (
          <>
            <div className="px-3.5 pt-2.5 pb-1">
              <input
                type="text"
                value={item.prTitle ?? ""}
                disabled={disabled}
                onKeyDown={handleShortcutSubmit}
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
              onKeyDown={handleShortcutSubmit}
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
                  <span className="min-w-0 max-w-full wrap-anywhere font-mono text-xs text-foreground">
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
                    disabled={cannotSubmit}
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
                  if (!cannotSubmit && e.key === "Enter" && !e.nativeEvent.isComposing && answerText.trim()) {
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
            onKeyDown={handleShortcutSubmit}
            onChange={(e) => onDraftChange(e.target.value)}
            aria-label="消息草稿"
            className="block w-full resize-none overflow-y-auto border-0 bg-transparent px-3.5 py-3 text-sm leading-relaxed text-foreground outline-none disabled:opacity-75"
          />
        )}
      </div>

      {/* Optional inline revision note when rejecting a write action */}
      {!resolved && !isQuestion && !isCommand && showRejectNote && (
        <div className="flex items-center gap-1.5 px-2 pt-2">
          <Input
            autoFocus
            value={rejectNote}
            disabled={disabled}
            onChange={(e) => setRejectNote(e.target.value)}
            onKeyDown={(e) => {
              if (!cannotSubmit && e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onResolve(
                  "rejected",
                  rejectNote.trim() ? { note: rejectNote.trim() } : undefined,
                );
              }
            }}
            placeholder="填写驳回或修改意见（如：语气再委婉些），Enter 驳回…"
            className="h-7 flex-1 rounded-md bg-background text-xs"
          />
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={cannotSubmit}
            className="h-7 shrink-0 rounded-md px-2.5 text-xs"
            onClick={() =>
              onResolve(
                "rejected",
                rejectNote.trim() ? { note: rejectNote.trim() } : undefined,
              )
            }
          >
            确认驳回
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-7 shrink-0 rounded-md text-muted-foreground"
            aria-label="收起修改意见"
            onClick={() => setShowRejectNote(false)}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Seamless Action Footer */}
      {!resolved && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 pr-1 pb-0.5 pl-2">
          <span className="text-xs text-muted-foreground">
            {offline ? "连接恢复后请核对状态" : item.warning}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {isQuestion ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={cannotSubmit}
                  className="h-7 px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => onResolve("rejected")}
                >
                  暂不回答
                </Button>
                <Button
                  size="sm"
                  disabled={cannotSubmit || !answerText.trim()}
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
                {!isCommand && !showRejectNote && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={cannotSubmit}
                    className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    title="带修改意见驳回，便于让 Lila 重写"
                    onClick={() => setShowRejectNote(true)}
                  >
                    <MessageSquareIcon className="size-3" />
                    <span>提意见</span>
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={cannotSubmit}
                  className="h-7 px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={() => {
                    const note = (isCommand ? commandNote : rejectNote).trim();
                    onResolve("rejected", note ? { note } : undefined);
                  }}
                >
                  驳回
                </Button>
                <Button
                  variant={isCommand ? "destructive" : "default"}
                  size="sm"
                  disabled={cannotSubmit}
                  title={`快捷提交（${SHORTCUTS.submitCard()}）`}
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
                    {item.confirmLabel ??
                      (isPr ? "创建 PR" : isCommand ? "确认执行命令" : "确认发送")}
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
