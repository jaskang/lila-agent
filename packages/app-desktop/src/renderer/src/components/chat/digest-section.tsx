import { AtSignIcon, ExternalLinkIcon, MessageSquareIcon } from "lucide-react";
import { ChannelGlyph } from "@/components/icons/brand-icons";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type {
  DigestItem,
  DigestSection as DigestSectionModel,
  DigestSource,
  SpaceBot,
} from "@/store/workspace-store";

interface DigestSectionProps {
  filtered?: boolean;
  title?: string;
  summary?: string;
  sources: DigestSource[];
  sections: DigestSectionModel[];
  archivedCount: number;
  totalCount?: number;
  workerBots?: SpaceBot[];
  onAskTopic: (prompt: string) => void;
  onQuoteItem?: (label: string, snippet: string) => void;
  onAssignBot?: (botName: string, prompt: string) => void;
  onViewFeed?: () => void;
}

function buildItemSummary(item: DigestItem): string {
  const parts = [
    item.lead ? `${item.lead}：` : "",
    item.code ? `${item.code} ` : "",
    item.text,
    item.afterCode ?? "",
  ];
  return parts.join("").trim();
}

export function DigestSection({
  title,
  filtered,
  summary,
  sources,
  sections,
  archivedCount,
  totalCount,
  workerBots = [],
  onAskTopic,
  onQuoteItem,
  onAssignBot,
  onViewFeed,
}: DigestSectionProps) {
  const renderedItemCount = sections.reduce((sum, sec) => sum + sec.items.length, 0);

  const openOriginalUrl = (url: string) => {
    if (window.lila?.openExternal) {
      void window.lila.openExternal(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="text-base font-semibold tracking-tight text-foreground">
          {title || "跨系统事务简报"}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {sources
            .map((src) =>
              filtered
                ? {
                    ...src,
                    count: sections.reduce(
                      (n, s) => n + s.items.filter((i) => i.icon === src.icon).length,
                      0,
                    ),
                  }
                : src,
            )
            .filter((src) => src.count)
            .map((src) => (
              <span
                key={src.label}
                title={src.label}
                className="inline-flex h-6 items-center gap-1 rounded-md bg-muted px-2 text-xs font-medium text-muted-foreground tabular-nums"
              >
                <ChannelGlyph icon={src.icon} className="size-3.5" />
                <span>{src.count}</span>
              </span>
            ))}
        </div>
      </div>

      {summary && (
        <div className="rounded-xl bg-surface/65 px-3.5 py-2.5 ring-1 ring-border">
          {filtered && <span className="text-xs text-muted-foreground">全空间摘要</span>}
          <MarkdownContent
            content={summary}
            className="text-sm leading-relaxed"
          />
        </div>
      )}

      <div className="flex flex-col gap-2">
        {sections.map((sec) => (
          <div
            key={sec.topic}
            className="flex flex-col gap-2 rounded-xl bg-surface px-3.5 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground">
                {sec.topicName}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() =>
                  onAskTopic(`展开说说「${sec.topicName}」今天最需要优先处理的事`)
                }
              >
                追问细节
              </Button>
            </div>

            <ul className="flex flex-col gap-1">
              {sec.items.map((item, idx) => {
                const itemText = buildItemSummary(item);
                return (
                  <li
                    key={`${sec.topic}-${idx}`}
                    className="group/item flex items-start justify-between gap-2 rounded-lg px-1.5 py-1 text-sm leading-relaxed text-muted-foreground transition-colors hover:bg-background/80"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <span
                        title={item.label}
                        className={cn(
                          "mt-1 inline-flex size-4 shrink-0 items-center justify-center",
                          item.urgent ? "text-warning-foreground" : "text-muted-foreground",
                        )}
                      >
                        <ChannelGlyph icon={item.icon} />
                      </span>
                      <span className="min-w-0 select-text">
                        {item.lead && (
                          <strong className="font-medium text-foreground">
                            {item.lead}：
                          </strong>
                        )}
                        {item.code && (
                          <code className="mr-1 rounded-sm bg-background px-1.5 py-0.5 font-mono text-xs text-foreground ring-1 ring-border">
                            {item.code}
                          </code>
                        )}
                        {item.text}
                        {item.afterCode}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-40 transition-opacity group-hover/item:opacity-100 focus-within:opacity-100">
                      {onQuoteItem && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                          title="引用追问"
                          aria-label="引用追问"
                          onClick={() =>
                            onQuoteItem(
                              `${sec.topicName} · ${item.label || "简报"}`,
                              itemText.slice(0, 140),
                            )
                          }
                        >
                          <MessageSquareIcon className="size-3.5" />
                        </Button>
                      )}

                      {onAssignBot && workerBots.length > 0 && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                title="交给成员处理"
                                aria-label="交给成员处理"
                              />
                            }
                          >
                            <AtSignIcon className="size-3.5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {workerBots.map((bot) => (
                              <DropdownMenuItem
                                key={bot.id}
                                className="gap-2 text-sm"
                                onClick={() =>
                                  onAssignBot(
                                    bot.name,
                                    `@${bot.name} 请帮我跟进处理这件事：${itemText}`,
                                  )
                                }
                              >
                                <span className="font-medium">交给 {bot.name}</span>
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}

                      {item.rawUrl && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                          title="打开原文"
                          aria-label="打开原文"
                          onClick={() => openOriginalUrl(item.rawUrl!)}
                        >
                          <ExternalLinkIcon className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground/75 tabular-nums">
        <span>
          {filtered
            ? `本主题 ${renderedItemCount} 条${totalCount !== undefined ? " · 全空间 " + totalCount + " 条" : ""}`
            : totalCount !== undefined
              ? `共汇总 ${totalCount} 条（已归档 ${archivedCount} 条）`
              : `已列出 ${renderedItemCount} 条（已归档 ${archivedCount} 条）`}
        </span>
        {onViewFeed && (archivedCount > 0 || (totalCount ?? 0) > 0) && (
          <button
            type="button"
            onClick={onViewFeed}
            className="font-medium text-info-foreground hover:underline"
          >
            查看外部动态
          </button>
        )}
      </div>
    </div>
  );
}
