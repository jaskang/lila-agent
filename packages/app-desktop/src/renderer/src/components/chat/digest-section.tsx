import { ChannelGlyph } from "@/components/icons/brand-icons";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DigestSection as DigestSectionModel, DigestSource } from "@/store/workspace-store";

interface DigestSectionProps {
  summary?: string;
  sources: DigestSource[];
  sections: DigestSectionModel[];
  archivedCount: number;
  totalCount?: number;
  onAskTopic: (prompt: string) => void;
}

export function DigestSection({
  summary,
  sources,
  sections,
  archivedCount,
  totalCount,
  onAskTopic,
}: DigestSectionProps) {
  const renderedItemCount = sections.reduce((sum, sec) => sum + sec.items.length, 0);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="text-sm font-semibold tracking-tight text-foreground">
          今日跨系统事务简报
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {sources.map((src) => (
            <span
              key={src.label}
              title={src.label}
              className="inline-flex h-[22px] items-center gap-1 rounded-md bg-muted px-2 text-[11.5px] font-medium text-muted-foreground tabular-nums"
            >
              <ChannelGlyph icon={src.icon} className="size-3" />
              <span>{src.count}</span>
            </span>
          ))}
        </div>
      </div>

      {summary && (
        <div className="rounded-xl bg-surface/65 px-3.5 py-2.5 ring-1 ring-border">
          <MarkdownContent
            content={summary}
            className="text-[13.5px] leading-[1.65]"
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
              <span className="text-[12.5px] font-semibold text-foreground">
                {sec.topicName}
              </span>
              <Button
                variant="ghost"
                size="xs"
                className="h-6 px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() =>
                  onAskTopic(`展开说说「${sec.topicName}」今天最需要优先处理的事`)
                }
              >
                追问细节
              </Button>
            </div>

            <ul className="flex flex-col gap-1.5">
              {sec.items.map((item, idx) => (
                <li
                  key={`${sec.topic}-${idx}`}
                  className="flex items-start gap-2 text-[13.5px] leading-[1.6] text-muted-foreground"
                >
                  <span
                    title={item.label}
                    className={cn(
                      "mt-[3px] inline-flex size-4 shrink-0 items-center justify-center",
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
                      <code className="mr-1 rounded-sm bg-background px-1.5 py-0.5 font-mono text-[12.5px] text-foreground ring-1 ring-border">
                        {item.code}
                      </code>
                    )}
                    {item.text}
                    {item.afterCode}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="text-[11.5px] text-muted-foreground/75 tabular-nums">
        {totalCount !== undefined
          ? `本次共汇总 ${totalCount} 条新增动态（含 ${archivedCount} 条非紧急动态已归档）`
          : `已列出 ${renderedItemCount} 条要点，另有 ${archivedCount} 条非紧急动态已归档`}
      </div>
    </div>
  );
}
