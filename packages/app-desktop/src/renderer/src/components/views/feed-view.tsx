import { RefreshCwIcon, SparklesIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { ChannelGlyph } from "@/components/icons/brand-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  extractWhatsAppContactNames,
  resolveContactIdsInText,
} from "@/lib/contact-display";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function FeedView() {
  const space = useActiveSpace();
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const feedFilter = useWorkspaceStore((s) => s.feedFilter);

  const contactNames = useMemo(
    () => extractWhatsAppContactNames(connectorAccounts),
    [connectorAccounts],
  );
  const setFeedFilter = useWorkspaceStore((s) => s.setFeedFilter);
  const fillComposer = useWorkspaceStore((s) => s.fillComposer);
  const syncActiveSpaceNow = useWorkspaceStore((s) => s.syncActiveSpaceNow);
  const runScheduleNow = useWorkspaceStore((s) => s.runScheduleNow);

  const [syncing, setSyncing] = useState(false);
  const [digesting, setDigesting] = useState(false);

  const sources = ["all", ...Array.from(new Set(space.events.map((e) => e.source)))];
  const filtered =
    feedFilter === "all"
      ? space.events
      : space.events.filter((e) => e.source === feedFilter);

  const handleSync = async () => {
    setSyncing(true);
    await syncActiveSpaceNow();
    setSyncing(false);
  };

  const handleDigest = async () => {
    setDigesting(true);
    await runScheduleNow();
    setDigesting(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            「{space.name}」动态与简报
          </span>
          <Badge
            variant="secondary"
            className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground"
          >
            默认静默入库
          </Badge>
        </div>
        <div className="flex items-center gap-1.5">
          {coreStatus === "connected" && (
            <Button
              variant="outline"
              size="xs"
              disabled={syncing}
              className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
              onClick={() => void handleSync()}
            >
              {syncing ? (
                <Spinner className="size-3" />
              ) : (
                <RefreshCwIcon className="size-3" />
              )}
              <span>立即同步</span>
            </Button>
          )}
          <Button
            size="xs"
            disabled={digesting}
            className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
            onClick={() => void handleDigest()}
          >
            {digesting ? (
              <Spinner className="size-3" />
            ) : (
              <SparklesIcon className="size-3" />
            )}
            <span>生成简报</span>
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[760px] flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-0.5">
              {sources.map((src) => {
                const active = feedFilter === src;
                return (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setFeedFilter(src)}
                    className={cn(
                      "h-[26px] rounded-md px-2.5 text-xs font-medium transition-colors",
                      active
                        ? "bg-info/10 text-info-foreground"
                        : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
                    )}
                  >
                    {src === "all" ? `全部来源 (${space.events.length})` : src}
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-muted-foreground/75">
              所有外部消息默认静默归档，仅高优规则实时穿透提醒
            </span>
          </div>

          <div className="flex flex-col gap-2.5">
            {filtered.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground/75">
                暂无已采集的外部动态。绑定 GitHub / Asana / Email 数据源后点击右上角「立即同步」即可拉取。
              </div>
            ) : (
              filtered.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-col gap-1.5 rounded-xl bg-surface px-4 py-3"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-background text-foreground ring-1 ring-border">
                        <ChannelGlyph icon={ev.icon} />
                      </span>
                      <span className="truncate text-[13px] font-semibold text-foreground">
                        {ev.title}
                      </span>
                      {ev.urgent ? (
                        <Badge
                          variant="secondary"
                          className="h-5 rounded-md bg-warning/15 px-1.5 text-[11px] font-medium text-warning-foreground"
                        >
                          高优穿透
                        </Badge>
                      ) : (
                        <Badge
                          variant="secondary"
                          className="h-5 rounded-md bg-background px-1.5 text-[11px] font-medium text-muted-foreground ring-1 ring-border"
                        >
                          静默入库
                        </Badge>
                      )}
                      <Badge
                        variant="secondary"
                        className="h-5 rounded-md bg-info/10 px-1.5 text-[11px] font-medium text-info-foreground"
                      >
                        {ev.topicName}
                      </Badge>
                    </div>
                    <span className="shrink-0 text-[11.5px] text-muted-foreground/75 tabular-nums">
                      {ev.source} · {ev.time}
                    </span>
                  </div>

                  <p className="select-text pl-8 text-[12.5px] leading-relaxed text-muted-foreground">
                    <strong className="font-medium text-foreground">
                      {resolveContactIdsInText(ev.author, contactNames)}
                    </strong>
                    ：{resolveContactIdsInText(ev.body, contactNames)}
                  </p>

                  <div className="flex justify-end pl-8">
                    <Button
                      variant="ghost"
                      size="xs"
                      className="h-6 px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={() =>
                        fillComposer(
                          `帮我跟进这条 ${ev.source} 动态：「${ev.title}」`,
                        )
                      }
                    >
                      回对话问 Lila
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
