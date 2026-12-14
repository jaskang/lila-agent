import { toast } from "@/components/ui/toast";
import { useActiveSpace } from "@/store/workspace-store";
import { useFeedScroll, useSessionValue } from "@/hooks/use-session-value";
import {
  ArrowLeftIcon,
  AtSignIcon,
  CalendarIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleDotIcon,
  CircleIcon,
  ExternalLinkIcon,
  GitPullRequestIcon,
  HistoryIcon,
  MailIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  ReplyIcon,
  SearchIcon,
  SparklesIcon,
  UserIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { resolveContactIdsInText } from "@/lib/contact-display";
import { cn } from "@/lib/utils";
import type {
  SpaceBot,
  SpaceEvent,
  SpaceScope,
} from "@/store/workspace-store";

interface DeduplicatedFeedItem {
  id: string;
  entityKey: string;
  timeMs: number;
  dateBucket: "today" | "yesterday" | "earlier";
  event: SpaceEvent;
  hasUndigested: boolean;
  isUrgent: boolean;
  history: SpaceEvent[];
}

const fullDateTimeFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DATE_BUCKET_LABELS: Record<"today" | "yesterday" | "earlier", string> = {
  today: "今天",
  yesterday: "昨天",
  earlier: "更早",
};

function getDateBucket(timeMs: number, now: Date): "today" | "yesterday" | "earlier" {
  if (!timeMs) return "earlier";
  const d = new Date(timeMs);
  if (d.toDateString() === now.toDateString()) return "today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "yesterday";
  return "earlier";
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getDueStatus(
  dueOn: string | null,
  completed: boolean | null,
): { label: string; tone: "destructive" | "warning" | "muted" } | null {
  if (!dueOn) return null;
  if (completed) {
    return { label: `截止 ${dueOn.slice(5)}`, tone: "muted" };
  }
  const today = getTodayIsoDate();
  if (dueOn < today) {
    return { label: `已逾期 ${dueOn.slice(5)}`, tone: "destructive" };
  }
  if (dueOn === today) {
    return { label: "今天截止", tone: "warning" };
  }
  return { label: `截止 ${dueOn.slice(5)}`, tone: "muted" };
}

function parseGitHubTitle(rawTitle: string): {
  number: string | null;
  cleanTitle: string;
} {
  const m = /^#(\d+)\s+(.+)$/.exec(rawTitle.trim());
  if (m) {
    return { number: `#${m[1]}`, cleanTitle: m[2]! };
  }
  return { number: null, cleanTitle: rawTitle };
}

function parseAsanaBody(body: string): {
  completed: boolean | null;
  dueOn: string | null;
  assignee: string | null;
  notes: string;
} {
  const lines = body.split("\n");
  const firstLine = lines[0]?.trim() ?? "";
  const looksLikeMeta =
    firstLine.startsWith("进行中") || firstLine.startsWith("已完成");

  if (!looksLikeMeta) {
    return { completed: null, dueOn: null, assignee: null, notes: body.trim() };
  }

  const parts = firstLine.split(" · ").map((s) => s.trim());
  let completed: boolean | null = null;
  let dueOn: string | null = null;
  let assignee: string | null = null;

  for (const p of parts) {
    if (p === "已完成") completed = true;
    else if (p === "进行中") completed = false;
    else if (p.startsWith("截止 ")) dueOn = p.slice(3).trim();
    else if (p.startsWith("负责人 ")) assignee = p.slice(4).trim();
    else if (p === "未指派") assignee = "未指派";
  }

  const rawNotes = lines.slice(1).join("\n").trim();
  // Collapse excessive blank lines in Asana notes for clean Markdown rendering
  const notes = rawNotes.replace(/\n{3,}/g, "\n\n");
  return { completed, dueOn, assignee, notes };
}

function parseEmailAuthor(author: string): { name: string; address: string | null } {
  const m = /^(.*?)\s*<([^>]+)>$/.exec(author.trim());
  if (m) {
    return {
      name: m[1]!.trim() || m[2]!.trim(),
      address: m[2]!.trim(),
    };
  }
  return { name: author.trim(), address: null };
}

function formatFullTime(ev: SpaceEvent): string {
  if (ev.occurredAt) {
    const ts = Date.parse(ev.occurredAt);
    if (Number.isFinite(ts)) {
      return fullDateTimeFormat.format(new Date(ts));
    }
  }
  return ev.time;
}

/**
 * Strips repeated workspace/owner prefix for clean display:
 * - Asana: "pathfinders.studio / Pawkit" -> "Pawkit"
 * - GitHub: "hongwu-team/creator-studio" -> "creator-studio"
 */
function shortenScopeName(fullName: string): string {
  const slashSpaced = fullName.indexOf(" / ");
  if (slashSpaced > 0 && slashSpaced + 3 < fullName.length) {
    return fullName.slice(slashSpaced + 3).trim();
  }
  const slashIdx = fullName.lastIndexOf("/");
  if (slashIdx > 0 && slashIdx + 1 < fullName.length) {
    return fullName.slice(slashIdx + 1).trim();
  }
  return fullName;
}

/**
 * Stable entity key to merge multiple sync snapshots of the same GitHub Issue/PR or Asana Task.
 */
function buildEntityKey(
  ev: SpaceEvent,
  channelMode: "github" | "asana" | "email",
): string {
  if (channelMode === "github") {
    if (ev.rawUrl) return `gh:${ev.rawUrl}`;
    if (ev.externalId) {
      const atIdx = ev.externalId.lastIndexOf("@");
      if (atIdx > 0) return ev.externalId.slice(0, atIdx);
    }
    const { number } = parseGitHubTitle(ev.title);
    if (number) return `gh:${ev.scopeId ?? ""}${number}`;
    return ev.id;
  }
  if (channelMode === "asana") {
    if (ev.rawUrl) return `asana:${ev.rawUrl}`;
    if (ev.externalId) {
      const atIdx = ev.externalId.lastIndexOf("@");
      if (atIdx > 0) return ev.externalId.slice(0, atIdx);
    }
    return `asana:${ev.scopeId ?? ""}:${ev.title.trim()}`;
  }
  return ev.id;
}

export function DetailFeed({
  channelMode,
  events,
  scopes,
  contactNames,
  workerBots,
  onOpenExternal,
  onQuote,
  onAskLila,
  onAssignBot,
}: {
  channelMode: "github" | "asana" | "email";
  events: SpaceEvent[];
  scopes: SpaceScope[];
  contactNames: Record<string, string>;
  workerBots: SpaceBot[];
  onOpenExternal: (url: string) => void;
  onQuote: (label: string, snippet: string) => void;
  onAskLila: (prompt: string) => void;
  onAssignBot: (botName: string, prompt: string) => void;
}) {
  const scopeById = useMemo(
    () => new Map(scopes.map((s) => [s.id, s])),
    [scopes],
  );
  const position = `${useActiveSpace().id}:${channelMode}:`;
  const listRef = useFeedScroll(position + "list");
  const [searchQuery, setSearchQuery] = useSessionValue(position + "searchQuery", "");
  const [onlyUndigested, setOnlyUndigested] = useSessionValue(position + "onlyUndigested", false);
  const [onlyOpenAsana, setOnlyOpenAsana] = useSessionValue(position + "onlyOpenAsana", false);
  const [scopeFilter, setScopeFilter] = useSessionValue(position + "scopeFilter", "all");
  const [scopesExpanded, setScopesExpanded] = useSessionValue(position + "scopesExpanded", true);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedId, setSelectedId] = useSessionValue<string | null>(position + "selectedId", null);
  const [mobileShowDetail, setMobileShowDetail] = useSessionValue(position + "mobileShowDetail", false);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  // Deduplicate snapshots per Issue/PR or Asana Task first, keeping latest snapshot + history
  const deduplicatedAll = useMemo<DeduplicatedFeedItem[]>(() => {
    const now = new Date();
    const groups = new Map<string, SpaceEvent[]>();

    for (const ev of events) {
      const key = buildEntityKey(ev, channelMode);
      const list = groups.get(key) ?? [];
      list.push(ev);
      groups.set(key, list);
    }

    const items: DeduplicatedFeedItem[] = [];
    for (const [entityKey, list] of groups.entries()) {
      list.sort((a, b) => {
        const ta = a.occurredAt ? Date.parse(a.occurredAt) : 0;
        const tb = b.occurredAt ? Date.parse(b.occurredAt) : 0;
        return tb - ta;
      });
      const latest = list[0]!;
      const ts = latest.occurredAt ? Date.parse(latest.occurredAt) : 0;
      const timeMs = Number.isFinite(ts) ? ts : 0;
      items.push({
        id: entityKey,
        entityKey,
        timeMs,
        dateBucket: getDateBucket(timeMs, now),
        event: latest,
        hasUndigested: list.some((e) => !e.digested),
        isUrgent: list.some((e) => e.urgent),
        history: list.slice(1),
      });
    }

    return items.sort((a, b) => b.timeMs - a.timeMs);
  }, [channelMode, events]);

  // Compute scope list with deduplicated item counts (for 1-per-row vertical selector)
  const availableScopes = useMemo(() => {
    if (channelMode !== "github" && channelMode !== "asana") return [];
    const map = new Map<
      string,
      { id: string; fullName: string; shortName: string; count: number }
    >();
    for (const item of deduplicatedAll) {
      const sid = item.event.scopeId;
      if (!sid) continue;
      const existing = map.get(sid);
      if (existing) {
        existing.count += 1;
      } else {
        const sc = scopeById.get(sid);
        if (sc) {
          map.set(sid, {
            id: sid,
            fullName: sc.name,
            shortName: shortenScopeName(sc.name),
            count: 1,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [channelMode, deduplicatedAll, scopeById]);

  const q = searchQuery.trim().toLowerCase();

  const entries = useMemo(() => {
    return deduplicatedAll.filter((item) => {
      const ev = item.event;
      if (onlyUndigested && !item.hasUndigested) return false;
      if (scopeFilter !== "all" && ev.scopeId !== scopeFilter) return false;
      if (channelMode === "asana" && onlyOpenAsana) {
        const parsed = parseAsanaBody(ev.body);
        if (parsed.completed) return false;
      }
      if (!q) return true;
      const authorText = resolveContactIdsInText(ev.author, contactNames).toLowerCase();
      const bodyText = resolveContactIdsInText(ev.body, contactNames).toLowerCase();
      return (
        ev.title.toLowerCase().includes(q) ||
        authorText.includes(q) ||
        bodyText.includes(q)
      );
    });
  }, [
    channelMode,
    contactNames,
    deduplicatedAll,
    onlyOpenAsana,
    onlyUndigested,
    q,
    scopeFilter,
  ]);

  useEffect(() => {
    if (selectedId && !deduplicatedAll.some(item => item.id === selectedId)) {
      setSelectedId(null);
      toast.add({title:"原动态已不在当前列表中，已返回可用的记录",type:"info"});
    }
  }, [selectedId, deduplicatedAll, setSelectedId]);
  const selectedEntry =
    entries.find((e) => e.id === selectedId) ?? entries[0] ?? null;

  useEffect(() => {
    setShowHistory(false);
  }, [selectedEntry?.id]);

  // Keyboard ↑ / ↓ (or j / k) quick navigation across list entries
  useEffect(() => {
    if (entries.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if(e.defaultPrevented || e.isComposing || document.querySelector('[role="dialog"]:not([data-slot="toast"]),[role="alertdialog"]'))return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      let delta = 0;
      if (e.key === "ArrowDown" || e.key === "j") delta = 1;
      else if (e.key === "ArrowUp" || e.key === "k") delta = -1;
      if (delta === 0) return;

      e.preventDefault();
      const currentIdx = entries.findIndex((item) => item.id === selectedEntry?.id);
      const nextIdx =
        currentIdx < 0
          ? 0
          : Math.min(entries.length - 1, Math.max(0, currentIdx + delta));
      const nextItem = entries[nextIdx];
      if (!nextItem) return;
      setSelectedId(nextItem.id);
      rowRefs.current.get(nextItem.id)?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [entries, selectedEntry?.id]);

  const undigestedTotal = deduplicatedAll.filter((e) => e.hasUndigested).length;
  // Only show scope tag on each row when viewing "all scopes" AND there are multiple scopes
  const showScopeTagInRow = scopeFilter === "all" && availableScopes.length > 1;

  const renderListRow = (entry: DeduplicatedFeedItem) => {
    const active = selectedEntry?.id === entry.id;
    const ev = entry.event;
    const fullScopeName = ev.scopeId ? scopeById.get(ev.scopeId)?.name : undefined;
    const shortScope = fullScopeName ? shortenScopeName(fullScopeName) : undefined;
    const authorDisplay = resolveContactIdsInText(ev.author, contactNames);
    const bodyDisplay = resolveContactIdsInText(ev.body, contactNames);

    if (channelMode === "github") {
      const { number, cleanTitle } = parseGitHubTitle(ev.title);
      const isPr = ev.eventType === "pr";
      return (
        <button
          key={entry.id}
          ref={(el) => {
            if (el) rowRefs.current.set(entry.id, el);
            else rowRefs.current.delete(entry.id);
          }}
          type="button"
          onClick={() => {
            setSelectedId(entry.id);
            setMobileShowDetail(true);
          }}
          className={cn(
            "flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-colors",
            active ? "bg-accent text-accent-foreground" : "hover:bg-muted/60",
          )}
        >
          <div className="flex items-start gap-2">
            <span
              className={cn(
                "mt-0.5 shrink-0",
                isPr ? "text-info-foreground" : "text-success-foreground",
              )}
              title={isPr ? "Pull Request" : "Issue"}
            >
              {isPr ? (
                <GitPullRequestIcon className="size-4" />
              ) : (
                <CircleDotIcon className="size-4" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-1.5">
                {entry.hasUndigested && (
                  <StatusDot tone="info" className="mt-1.5 shrink-0" />
                )}
                <div className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug font-medium text-foreground">
                  {number && (
                    <span className="mr-1.5 font-mono text-xs text-muted-foreground">
                      {number}
                    </span>
                  )}
                  {cleanTitle}
                </div>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                {showScopeTagInRow && shortScope && (
                  <span
                    title={fullScopeName}
                    className="max-w-[110px] truncate font-mono"
                  >
                    {shortScope}
                  </span>
                )}
                <span className="truncate">{authorDisplay}</span>
                {entry.isUrgent && (
                  <span className="shrink-0 rounded bg-warning/15 px-1.5 py-0.5 text-xs font-medium text-warning-foreground">
                    重要
                  </span>
                )}
                <span className="ml-auto shrink-0 tabular-nums text-muted-foreground/75">
                  {ev.time}
                </span>
              </div>
            </div>
          </div>
        </button>
      );
    }

    if (channelMode === "asana") {
      const parsed = parseAsanaBody(bodyDisplay);
      const dueStatus = getDueStatus(parsed.dueOn, parsed.completed);
      return (
        <button
          key={entry.id}
          ref={(el) => {
            if (el) rowRefs.current.set(entry.id, el);
            else rowRefs.current.delete(entry.id);
          }}
          type="button"
          onClick={() => {
            setSelectedId(entry.id);
            setMobileShowDetail(true);
          }}
          className={cn(
            "flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-colors",
            active ? "bg-accent text-accent-foreground" : "hover:bg-muted/60",
          )}
        >
          <div className="flex items-start gap-2">
            <span
              className={cn(
                "mt-0.5 shrink-0",
                parsed.completed
                  ? "text-success-foreground"
                  : "text-muted-foreground",
              )}
            >
              {parsed.completed ? (
                <CheckCircle2Icon className="size-4" />
              ) : (
                <CircleIcon className="size-4" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-1.5">
                {entry.hasUndigested && (
                  <StatusDot tone="info" className="mt-1.5 shrink-0" />
                )}
                <div
                  className={cn(
                    "line-clamp-2 min-w-0 flex-1 text-sm leading-snug font-medium",
                    parsed.completed
                      ? "text-muted-foreground line-through"
                      : "text-foreground",
                  )}
                >
                  {ev.title}
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {showScopeTagInRow && shortScope && (
                  <span title={fullScopeName} className="max-w-[104px] truncate">
                    {shortScope}
                  </span>
                )}
                {parsed.assignee && parsed.assignee !== "未指派" && (
                  <span className="truncate">{parsed.assignee}</span>
                )}
                {dueStatus && (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-xs font-medium tabular-nums",
                      dueStatus.tone === "destructive"
                        ? "bg-destructive/10 text-destructive-foreground"
                        : dueStatus.tone === "warning"
                          ? "bg-warning/15 text-warning-foreground"
                          : "bg-surface text-muted-foreground ring-1 ring-border",
                    )}
                  >
                    {dueStatus.label}
                  </span>
                )}
                <span className="ml-auto shrink-0 tabular-nums text-muted-foreground/75">
                  {ev.time}
                </span>
              </div>
            </div>
          </div>
        </button>
      );
    }

    // Email row
    const sender = parseEmailAuthor(authorDisplay);
    return (
      <button
        key={entry.id}
        ref={(el) => {
          if (el) rowRefs.current.set(entry.id, el);
          else rowRefs.current.delete(entry.id);
        }}
        type="button"
        onClick={() => {
          setSelectedId(entry.id);
          setMobileShowDetail(true);
        }}
        className={cn(
          "flex w-full flex-col gap-0.5 rounded-xl px-3 py-2.5 text-left transition-colors",
          active ? "bg-accent text-accent-foreground" : "hover:bg-muted/60",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5">
            {entry.hasUndigested && <StatusDot tone="info" className="shrink-0" />}
            <span className="truncate text-sm font-semibold text-foreground">
              {sender.name}
            </span>
          </span>
          <span className="shrink-0 text-xs text-muted-foreground/75 tabular-nums">
            {ev.time}
          </span>
        </div>
        <div className="truncate text-sm font-medium text-foreground">
          {ev.title}
        </div>
        <div className="line-clamp-1 text-xs text-muted-foreground">
          {bodyDisplay}
        </div>
      </button>
    );
  };

  const renderDetailPane = (entry: DeduplicatedFeedItem) => {
    const ev = entry.event;
    const scope = ev.scopeId ? scopeById.get(ev.scopeId) : undefined;
    const authorDisplay = resolveContactIdsInText(ev.author, contactNames);
    const bodyDisplay = resolveContactIdsInText(ev.body, contactNames);
    const fullTime = formatFullTime(ev);

    const ghTitle = channelMode === "github" ? parseGitHubTitle(ev.title) : null;
    const asanaData = channelMode === "asana" ? parseAsanaBody(bodyDisplay) : null;
    const asanaDue = asanaData
      ? getDueStatus(asanaData.dueOn, asanaData.completed)
      : null;
    const emailSender =
      channelMode === "email" ? parseEmailAuthor(authorDisplay) : null;
    const isGitHubPr = channelMode === "github" && ev.eventType === "pr";

    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {/* Clean Single-Line Detail Toolbar */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-7 shrink-0 @min-[43rem]/feed:hidden"
              aria-label="返回列表"
              onClick={() => setMobileShowDetail(false)}
            >
              <ArrowLeftIcon className="size-4" />
            </Button>
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-surface text-foreground ring-1 ring-border">
              <ChannelGlyph icon={ev.icon} />
            </span>
            <span className="truncate text-xs font-medium text-muted-foreground">
              {scope?.name ? `${ev.source} · ${scope.name}` : ev.source}
            </span>
            {entry.isUrgent && (
              <Badge
                variant="secondary"
                className="h-5 shrink-0 rounded-md bg-warning/15 px-1.5 text-xs font-medium text-warning-foreground"
              >
                重要
              </Badge>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {channelMode === "email" ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                onClick={() =>
                  onAskLila(
                    `帮我起草一封回复给 ${authorDisplay} 的邮件，主题「${ev.title}」（发出前给我确认）`,
                  )
                }
              >
                <ReplyIcon className="size-3.5" />
                <span>起草回信</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                onClick={() =>
                  onQuote(
                    `${ev.source} · ${ev.title}`,
                    bodyDisplay,
                  )
                }
              >
                <MessageSquareIcon className="size-3.5" />
                <span>引用追问</span>
              </Button>
            )}

            {ev.rawUrl && (
              <Button
                type="button"
                size="sm"
                className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                onClick={() => onOpenExternal(ev.rawUrl!)}
              >
                <ExternalLinkIcon className="size-3.5" />
                <span>打开原文</span>
              </Button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
                    aria-label="更多操作"
                  />
                }
              >
                <MoreHorizontalIcon className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {channelMode === "email" && (
                  <DropdownMenuItem
                    className="gap-2 text-sm"
                    onClick={() =>
                      onQuote(
                        `${ev.source} · ${ev.title}`,
                        bodyDisplay,
                      )
                    }
                  >
                    <MessageSquareIcon className="size-3.5 text-muted-foreground" />
                    <span>引用追问</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  className="gap-2 text-sm"
                  onClick={() =>
                    onAskLila(
                      channelMode === "github"
                        ? `请帮我分析这条 GitHub ${isGitHubPr ? "PR" : "Issue"}「${ev.title}」，总结要点并给出处理建议`
                        : `帮我梳理这条 ${ev.source} 动态「${ev.title}」的重点和下一步建议`,
                    )
                  }
                >
                  <SparklesIcon className="size-3.5 text-muted-foreground" />
                  <span>让 Lila 分析建议</span>
                </DropdownMenuItem>
                {workerBots.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    {workerBots.map((bot) => (
                      <DropdownMenuItem
                        key={bot.id}
                        className="gap-2 text-sm"
                        onClick={() =>
                          onAssignBot(
                            bot.name,
                            `@${bot.name} 请帮我跟进处理这条 ${ev.source} 动态：「${ev.title}」${ev.rawUrl ? ` (${ev.rawUrl})` : ""}`,
                          )
                        }
                      >
                        <AtSignIcon className="size-3.5 text-muted-foreground" />
                        <span>交给 {bot.name}</span>
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Detail Content Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 md:px-7">
          <div className="mx-auto flex max-w-[680px] flex-col gap-5">
            {/* Title & Non-redundant Metadata */}
            <div className="flex flex-col gap-2.5 border-b border-border pb-4">
              {channelMode === "github" && ghTitle ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="secondary"
                      className={cn(
                        "h-5 gap-1 rounded-md px-2 text-xs font-medium",
                        isGitHubPr
                          ? "bg-info/10 text-info-foreground"
                          : "bg-success/10 text-success-foreground",
                      )}
                    >
                      {isGitHubPr ? (
                        <GitPullRequestIcon className="size-3.5" />
                      ) : (
                        <CircleDotIcon className="size-3.5" />
                      )}
                      <span>{isGitHubPr ? "Pull Request" : "Issue"}</span>
                    </Badge>
                    {ghTitle.number && (
                      <span className="font-mono text-xs text-muted-foreground">
                        {ghTitle.number}
                      </span>
                    )}
                  </div>
                  <h2 className="select-text text-base leading-snug font-semibold tracking-tight text-foreground">
                    {ghTitle.cleanTitle}
                  </h2>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <UserIcon className="size-3.5" />
                      <span>{authorDisplay}</span>
                    </span>
                    <span className="tabular-nums">更新于 {fullTime}</span>
                  </div>
                </>
              ) : channelMode === "asana" && asanaData ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="secondary"
                      className={cn(
                        "h-5 gap-1 rounded-md px-2 text-xs font-medium",
                        asanaData.completed
                          ? "bg-success/10 text-success-foreground"
                          : "bg-info/10 text-info-foreground",
                      )}
                    >
                      {asanaData.completed ? (
                        <CheckCircle2Icon className="size-3.5" />
                      ) : (
                        <CircleIcon className="size-3.5" />
                      )}
                      <span>{asanaData.completed ? "已完成" : "进行中"}</span>
                    </Badge>
                    {asanaDue && (
                      <Badge
                        variant="secondary"
                        className={cn(
                          "h-5 gap-1 rounded-md px-2 text-xs font-medium tabular-nums",
                          asanaDue.tone === "destructive"
                            ? "bg-destructive/10 text-destructive-foreground"
                            : asanaDue.tone === "warning"
                              ? "bg-warning/15 text-warning-foreground"
                              : "bg-surface text-muted-foreground",
                        )}
                      >
                        <CalendarIcon className="size-3" />
                        <span>{asanaDue.label}</span>
                      </Badge>
                    )}
                  </div>
                  <h2 className="select-text text-base leading-snug font-semibold tracking-tight text-foreground">
                    {ev.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <UserIcon className="size-3.5" />
                      <span>负责人：{asanaData.assignee || authorDisplay}</span>
                    </span>
                    {asanaData.dueOn && (
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <CalendarIcon className="size-3.5" />
                        <span>截止：{asanaData.dueOn}</span>
                      </span>
                    )}
                    <span className="tabular-nums">更新于 {fullTime}</span>
                  </div>
                </>
              ) : emailSender ? (
                <>
                  <h2 className="select-text text-base leading-snug font-semibold tracking-tight text-foreground">
                    {ev.title}
                  </h2>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-3.5 py-2.5 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <MailIcon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="font-medium text-foreground">
                        {emailSender.name}
                      </span>
                      {emailSender.address && (
                        <span className="select-text truncate font-mono text-muted-foreground">
                          &lt;{emailSender.address}&gt;
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {fullTime}
                    </span>
                  </div>
                </>
              ) : null}
            </div>

            {/* Body Content */}
            {channelMode === "github" ? (
              <div className="select-text">
                <MarkdownContent content={bodyDisplay} />
              </div>
            ) : channelMode === "asana" && asanaData ? (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  任务说明
                </span>
                {asanaData.notes ? (
                  <div className="select-text rounded-xl bg-surface/60 p-4">
                    <MarkdownContent content={asanaData.notes} />
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    该任务暂无补充描述，可点击右上角「打开原文」在 Asana 中查看完整评论与子任务。
                  </p>
                )}
              </div>
            ) : (
              <div className="select-text rounded-xl bg-surface/50 p-4 text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground">
                {bodyDisplay}
              </div>
            )}

            {/* Collapsible earlier sync snapshots (merged duplicates) */}
            {entry.history.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <HistoryIcon className="size-3.5" />
                  <span>
                    历史变动快照（另有 {entry.history.length} 次较早更新已合并）
                  </span>
                  {showHistory ? (
                    <ChevronDownIcon className="size-3.5" />
                  ) : (
                    <ChevronRightIcon className="size-3.5" />
                  )}
                </button>
                {showHistory && (
                  <div className="flex flex-col gap-1.5">
                    {entry.history.map((hist) => (
                      <div
                        key={hist.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-surface/70 px-3 py-2 text-xs text-muted-foreground"
                      >
                        <span className="min-w-0 truncate">
                          {hist.title} — {hist.body.split("\n")[0]}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {formatFullTime(hist)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left: Compact Scannable List with integrated search & 1-per-row project/repo list */}
      <aside
        className={cn(
          "flex min-h-0 w-full shrink-0 flex-col border-r border-border bg-surface/50 @min-[43rem]/feed:w-[290px] @min-[60rem]/feed:w-[320px]",
          mobileShowDetail ? "hidden @min-[43rem]/feed:flex" : "flex",
        )}
      >
        {/* Integrated Search & Filter Bar */}
        <div className="flex shrink-0 flex-col gap-2 border-b border-border p-2.5">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                channelMode === "github"
                  ? "搜索 PR / Issue 或作者…"
                  : channelMode === "asana"
                    ? "搜索任务或负责人…"
                    : "搜索邮件主题或发件人…"
              }
              className="h-8 rounded-lg bg-background pr-7 pl-8 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => setSearchQuery("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <XIcon className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 px-0.5 text-xs">
            <span className="text-muted-foreground tabular-nums">
              {entries.length} 条记录
            </span>
            <div className="flex items-center gap-1">
              {channelMode === "asana" && (
                <button
                  type="button"
                  onClick={() => setOnlyOpenAsana((v) => !v)}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-xs font-medium transition-colors",
                    onlyOpenAsana
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  仅进行中
                </button>
              )}
              {undigestedTotal > 0 && (
                <button
                  type="button"
                  onClick={() => setOnlyUndigested((v) => !v)}
                  className={cn(
                    "rounded-md px-2 py-0.5 text-xs font-medium transition-colors",
                    onlyUndigested
                      ? "bg-info/15 text-info-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  仅未汇总 ({undigestedTotal})
                </button>
              )}
            </div>
          </div>

          {/* One-per-row vertical Project / Repo filter (clear full names, no truncated chip wall) */}
          {availableScopes.length > 1 && (
            <div className="flex flex-col gap-1 border-t border-border pt-2">
              <button
                type="button"
                onClick={() => setScopesExpanded((v) => !v)}
                className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <span>
                  按{channelMode === "github" ? "仓库" : "项目"}筛选 ({availableScopes.length})
                </span>
                {scopesExpanded ? (
                  <ChevronDownIcon className="size-3.5" />
                ) : (
                  <ChevronRightIcon className="size-3.5" />
                )}
              </button>
              {scopesExpanded && (
                <div className="flex max-h-40 flex-col gap-0.5 overflow-y-auto pr-0.5">
                  <button
                    type="button"
                    onClick={() => setScopeFilter("all")}
                    className={cn(
                      "flex h-7 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-xs transition-colors",
                      scopeFilter === "all"
                        ? "bg-background font-medium text-foreground shadow-2xs ring-1 ring-border"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <span className="truncate">
                      全部{channelMode === "github" ? "仓库" : "项目"}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground/75">
                      {deduplicatedAll.length}
                    </span>
                  </button>
                  {availableScopes.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      title={sc.fullName}
                      onClick={() => setScopeFilter(sc.id)}
                      className={cn(
                        "flex h-7 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-xs transition-colors",
                        scopeFilter === sc.id
                          ? "bg-background font-medium text-foreground shadow-2xs ring-1 ring-border"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      <span className="truncate">{sc.shortName}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground/75">
                        {sc.count}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Date-Grouped List */}
        <div ref={listRef} className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          {entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              当前筛选条件下暂无动态记录
            </div>
          ) : (
            entries.map((entry, idx) => {
              const prev = entries[idx - 1];
              const showBucket = !prev || prev.dateBucket !== entry.dateBucket;
              return (
                <div key={entry.id} className="flex flex-col">
                  {showBucket && (
                    <div
                      className={cn(
                        "px-2.5 pb-1 text-xs font-medium text-muted-foreground/75",
                        idx > 0 ? "pt-3" : "pt-0.5",
                      )}
                    >
                      {DATE_BUCKET_LABELS[entry.dateBucket]}
                    </div>
                  )}
                  {renderListRow(entry)}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right: Detail Reader */}
      <div
        className={cn(
          "min-h-0 min-w-0 flex-1 flex-col",
          mobileShowDetail ? "flex" : "hidden @min-[43rem]/feed:flex",
        )}
      >
        {selectedEntry ? (
          renderDetailPane(selectedEntry)
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            选择左侧条目查看详情（支持 ↑ ↓ 键切换）
          </div>
        )}
      </div>
    </div>
  );
}
