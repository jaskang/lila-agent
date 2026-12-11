import { AlertCircleIcon, QuoteIcon } from "lucide-react";
import { MessageAttachmentsList } from "@/components/chat/attachment-preview";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

const timestampFmt = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function SourceMessageDialog() {
  const inspected = useWorkspaceStore((s) => s.inspectedMessage);
  const closeInspectedMessage = useWorkspaceStore((s) => s.closeInspectedMessage);
  const setComposerQuote = useWorkspaceStore((s) => s.setComposerQuote);
  const activeSpace = useActiveSpace();
  const spaces = useWorkspaceStore((s) => s.spaces);

  const open = inspected !== null;
  const targetSpace =
    spaces.find((sp) => sp.id === inspected?.spaceId) ?? activeSpace;

  const resolveSender = (senderType: string, senderBotId: string | null) => {
    if (senderType === "user") return "你";
    if (senderType === "system") return "系统";
    if (senderBotId) {
      const bot = targetSpace.bots.find((b) => b.id === senderBotId);
      if (bot) return bot.name;
    }
    return "Lila";
  };

  const targetMsg = inspected?.message;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeInspectedMessage();
      }}
    >
      <DialogContent className="flex max-h-[80vh] max-w-[600px] flex-col gap-3">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="text-base">历史消息原文</DialogTitle>
              <DialogDescription className="text-xs">
                {targetSpace.name} · 记忆来源上下文回看
              </DialogDescription>
            </div>
            {targetMsg && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                className="h-7 gap-1 rounded-md px-2.5 text-xs"
                onClick={() => {
                  const sender = resolveSender(
                    targetMsg.senderType,
                    targetMsg.senderBotId,
                  );
                  const trimmed = targetMsg.content.trim();
                  const snippet = trimmed.slice(0, 140).replace(/\n+/g, " ");
                  closeInspectedMessage();
                  setComposerQuote({
                    label: `${sender} 的历史消息`,
                    snippet: `${snippet}${trimmed.length > 140 ? "…" : ""}`,
                    fullText: trimmed,
                    sourceId: targetMsg.id,
                    sourceKind: "message",
                  });
                }}
              >
                <QuoteIcon className="size-3" />
                <span>引用追问</span>
              </Button>
            )}
          </div>
        </DialogHeader>

        {inspected?.loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Spinner className="size-4" />
            <span>正在加载历史原文…</span>
          </div>
        ) : inspected?.error ? (
          <div className="flex items-start gap-2 rounded-xl bg-destructive/10 px-3.5 py-3 text-sm text-destructive-foreground">
            <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
            <span>{inspected.error}</span>
          </div>
        ) : targetMsg ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
            {[...inspected.before, targetMsg, ...inspected.after].map((msg) => {
              const isTarget = msg.id === targetMsg.id;
              const sender = resolveSender(msg.senderType, msg.senderBotId);
              return (
                <div
                  key={msg.id}
                  className={cn(
                    "rounded-xl px-3.5 py-2.5 text-sm",
                    isTarget
                      ? "bg-info/10 ring-1 ring-info/40"
                      : "bg-surface/70 opacity-85",
                  )}
                >
                  <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-foreground">
                      {sender}
                    </span>
                    <time
                      dateTime={msg.createdAt}
                      className="text-muted-foreground tabular-nums"
                    >
                      {timestampFmt.format(new Date(msg.createdAt))}
                    </time>
                    {isTarget && (
                      <Badge
                        variant="secondary"
                        className="h-4 rounded bg-info/15 px-1.5 text-[11px] font-medium text-info-foreground"
                      >
                        来源原文
                      </Badge>
                    )}
                    {msg.archivedInSummaryId && (
                      <Badge variant="secondary" className="h-4 rounded px-1.5 text-[11px]">
                        已归档
                      </Badge>
                    )}
                  </div>
                  {msg.senderType === "user" ? (
                    <div className="flex flex-col gap-2">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <MessageAttachmentsList
                          attachments={msg.attachments}
                          align="start"
                          className="max-w-full"
                        />
                      )}
                      {msg.content.trim().length > 0 && (
                        <p className="select-text whitespace-pre-wrap break-words leading-relaxed text-foreground">
                          {msg.content}
                        </p>
                      )}
                    </div>
                  ) : (
                    <MarkdownContent content={msg.content} />
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
