import { ChevronRightIcon, FileDiffIcon } from "lucide-react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { PendingItem, Tone } from "@/store/workspace-store";

interface ActionCardProps {
  item: PendingItem;
  onDraftChange: (draft: string) => void;
  onPrTitleChange: (title: string) => void;
  onOpenDiff: () => void;
  onResolve: (decision: "approved" | "rejected") => void;
}

export function ActionCard({
  item,
  onDraftChange,
  onPrTitleChange,
  onOpenDiff,
  onResolve,
}: ActionCardProps) {
  const resolved = item.status !== "pending";
  const isPr = item.kind === "pr";
  const isCommand = item.kind === "command";
  const dotTone: Tone =
    item.status === "approved"
      ? "success"
      : item.status === "rejected"
        ? "muted"
        : "warning";
  const statusLabel =
    item.status === "approved"
      ? isPr
        ? "已创建 PR"
        : isCommand
          ? "已批准执行"
          : "已发送"
      : item.status === "rejected"
        ? "已驳回"
        : "待确认";

  return (
    <div
      id={`card-${item.id}`}
      className={cn(
        "flex flex-col rounded-2xl bg-surface p-1.5 transition-opacity duration-150",
        resolved && "opacity-65",
      )}
    >
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2.5 px-2 pt-1 pb-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            title={item.channel}
            className={cn(
              "inline-flex size-[22px] shrink-0 items-center justify-center rounded-md",
              item.icon === "whatsapp"
                ? "bg-success/10 text-success-foreground"
                : "bg-background text-foreground ring-1 ring-border",
            )}
          >
            <ChannelGlyph icon={item.icon} />
          </span>
          <span className="text-[13px] font-semibold tracking-tight text-foreground">
            {item.title}
          </span>
          {isPr && item.branch && item.baseBranch ? (
            <span className="inline-flex h-5 items-center rounded-sm bg-background px-1.5 font-mono text-[11px] text-muted-foreground ring-1 ring-border">
              {item.branch} → {item.baseBranch}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">{item.target}</span>
          )}
        </div>

        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
          <StatusDot tone={dotTone} />
          <span>{statusLabel}</span>
        </span>
      </div>

      {/* Pure Inset Surface */}
      <div className="overflow-hidden rounded-[9px] bg-background ring-1 ring-border shadow-2xs transition-shadow focus-within:ring-2 focus-within:ring-ring/50">
        {isPr ? (
          <>
            <div className="px-3.5 pt-2.5 pb-1">
              <input
                type="text"
                value={item.prTitle ?? ""}
                disabled={resolved}
                onChange={(e) => onPrTitleChange(e.target.value)}
                aria-label="Pull Request 标题"
                className="w-full border-0 bg-transparent text-[13.5px] font-semibold tracking-tight text-foreground outline-none disabled:opacity-75"
              />
            </div>
            <textarea
              rows={1}
              value={item.draft}
              disabled={resolved}
              onChange={(e) => onDraftChange(e.target.value)}
              aria-label="Pull Request 说明"
              className="block w-full resize-none border-0 bg-transparent px-3.5 pt-0.5 pb-2.5 text-[12.5px] leading-relaxed text-muted-foreground outline-none disabled:opacity-75"
            />
            {item.diffFile && (
              <button
                type="button"
                onClick={onOpenDiff}
                className="flex w-full items-center justify-between gap-2.5 border-t border-border bg-surface px-3.5 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <FileDiffIcon className="size-3.5 shrink-0" />
                  <span className="font-mono text-[11.5px] text-foreground">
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
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] font-medium">
                  查看变更
                  <ChevronRightIcon className="size-3.5" />
                </span>
              </button>
            )}
          </>
        ) : (
          <textarea
            rows={2}
            value={item.draft}
            disabled={resolved}
            onChange={(e) => onDraftChange(e.target.value)}
            aria-label="消息草稿"
            className="block w-full resize-none border-0 bg-transparent px-3.5 py-3 text-[13.5px] leading-[1.65] text-foreground outline-none disabled:opacity-75"
          />
        )}
      </div>

      {/* Seamless Action Footer */}
      {!resolved && (
        <div className="flex items-center justify-between gap-2.5 pt-2 pr-1 pb-0.5 pl-2">
          <span className="text-[11.5px] text-muted-foreground">
            {item.warning}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="xs"
              className="h-[26px] px-2.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => onResolve("rejected")}
            >
              驳回
            </Button>
            <Button
              size="xs"
              className="h-[26px] rounded-lg px-2.5 text-xs font-medium"
              onClick={() => onResolve("approved")}
            >
              {isPr ? "推送并创建 PR" : isCommand ? "确认执行" : "确认发送"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
