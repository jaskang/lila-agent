import { useFeedScroll, useSessionValue } from "@/hooks/use-session-value";
import { useDraft } from "@/hooks/use-draft";
import { useActiveSpace } from "@/store/workspace-store";
import {
  ArrowLeftIcon,
  AtSignIcon,
  CheckIcon,
  CopyIcon,
  MessageSquareIcon,
  PencilIcon,
  SearchIcon,
  SendIcon,
  SparklesIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { toast } from "@/components/ui/toast";
import { resolveContactIdsInText } from "@/lib/contact-display";
import { cn } from "@/lib/utils";
import type {
  SpaceBot,
  SpaceEvent,
  SpaceScope,
} from "@/store/workspace-store";

interface WhatsAppMessageItem {
  event: SpaceEvent;
  rawSenderId: string | null;
  senderName: string;
  isNumericFallback: boolean;
  isFromMe: boolean;
  mentionsMe: boolean;
  displayBody: string;
  timeMs: number;
  clockTime: string;
  dateKey: string;
  dateLabel: string;
}

interface WhatsAppChatThread {
  id: string;
  name: string;
  isGroup: boolean;
  messages: WhatsAppMessageItem[];
  latestTimeMs: number;
  latestClock: string;
  latestPreview: string;
  latestSender: string;
  undigestedCount: number;
  urgentCount: number;
  firstUndigestedIndex: number;
}

const SENDER_TONE_CLASSES = [
  "text-info-foreground",
  "text-success-foreground",
  "text-warning-foreground",
  "text-foreground",
] as const;

const dayLabelFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  weekday: "short",
});

const clockFormat = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function hashSenderTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return SENDER_TONE_CLASSES[Math.abs(hash) % SENDER_TONE_CLASSES.length]!;
}

function formatDateLabel(date: Date, now: Date): string {
  if (date.toDateString() === now.toDateString()) return "今天";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "昨天";
  return dayLabelFormat.format(date);
}

function isNumericIdentity(val: string): boolean {
  return /^\+?\d{6,20}$/.test(val.trim());
}

function extractRawSenderToken(rawAuthor: string): string {
  const sepIdx = rawAuthor.indexOf(" · ");
  return sepIdx > 0 ? rawAuthor.slice(sepIdx + 3).trim() : rawAuthor.trim();
}

function parseWhatsAppAuthor(
  rawAuthor: string,
  contactNames: Record<string, string>,
  scopeName?: string,
): {
  chatLabel: string;
  senderName: string;
  rawSenderId: string | null;
  isGroupAuthor: boolean;
} {
  const rawToken = extractRawSenderToken(rawAuthor);
  const rawSenderId = isNumericIdentity(rawToken)
    ? rawToken.replace(/^\+/, "")
    : null;

  const resolved = resolveContactIdsInText(rawAuthor, contactNames);
  const sepIdx = resolved.indexOf(" · ");
  if (sepIdx > 0) {
    return {
      chatLabel: scopeName || resolved.slice(0, sepIdx).trim(),
      senderName: resolved.slice(sepIdx + 3).trim(),
      rawSenderId,
      isGroupAuthor: true,
    };
  }
  return {
    chatLabel: scopeName || resolved.trim(),
    senderName: resolved.trim(),
    rawSenderId,
    isGroupAuthor: false,
  };
}

function isSelfSender(senderName: string): boolean {
  const trimmed = senderName.trim();
  return trimmed === "我" || trimmed.endsWith("(我)") || trimmed.endsWith("（我）");
}

function getInitial(name: string): string {
  const cleaned = name.replace(/^[^\p{L}\p{N}]+/u, "").trim();
  return (cleaned[0] ?? name[0] ?? "W").toUpperCase();
}

function extractBracketSignature(body: string): {
  signature: string | null;
  cleanBody: string;
} {
  const m = /^\[([^\]\n]{1,24})\][:：]\s*/.exec(body);
  if (!m) return { signature: null, cleanBody: body };
  const sig = m[1]!.trim();
  // Exclude media placeholders like [图片], [语音], [视频], [文件], [贴纸], [@我]
  if (
    !sig ||
    isNumericIdentity(sig) ||
    /^(@我|图片|语音|视频|文件|贴纸|位置|联系人|表情|引用)$/.test(sig)
  ) {
    return { signature: null, cleanBody: body };
  }
  return {
    signature: sig,
    cleanBody: body.slice(m[0].length),
  };
}

function SenderAliasTrigger({
  rawSenderId,
  displayName,
  isNumericFallback,
  toneClass,
  onRename,
}: {
  rawSenderId: string | null;
  displayName: string;
  isNumericFallback: boolean;
  toneClass: string;
  onRename?: (contactId: string, name: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  if (!rawSenderId || !onRename) {
    return (
      <span className={cn("mb-1 pl-1 text-xs font-medium", toneClass)}>
        {displayName}
      </span>
    );
  }

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setDraft(isNumericFallback ? "" : displayName);
    }
  };

  const commit = async () => {
    const trimmed = draft.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    const ok = await onRename(rawSenderId, trimmed);
    setSaving(false);
    if (ok) {
      setOpen(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <button
            type="button"
            title="点击为这位联系人备注姓名"
            className={cn(
              "group/sender mb-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium transition-colors hover:bg-muted",
              toneClass,
            )}
          />
        }
      >
        <span>{displayName}</span>
        <PencilIcon
          className={cn(
            "size-3 text-muted-foreground transition-opacity",
            isNumericFallback
              ? "opacity-70 group-hover/sender:opacity-100"
              : "opacity-0 group-hover/sender:opacity-100",
          )}
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void commit();
          }}
          className="flex flex-col gap-2"
        >
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold text-foreground">
              备注联系人姓名
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              ID: {rawSenderId}
            </span>
          </div>
          <Input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="输入真实姓名或称呼…"
            className="h-8 text-xs"
          />
          <div className="flex items-center justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={!draft.trim() || saving}
              className="h-7 px-2.5 text-xs"
            >
              {saving ? "保存中…" : "保存备注"}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

export function WhatsAppFeed({
  events,
  scopes,
  contactNames,
  workerBots,
  onRenameContact,
  onQuote,
  onAskLila,
  onAssignBot,
}: {
  events: SpaceEvent[];
  scopes: SpaceScope[];
  contactNames: Record<string, string>;
  workerBots: SpaceBot[];
  onRenameContact?: (contactId: string, displayName: string) => Promise<boolean>;
  onQuote: (label: string, snippet: string) => void;
  onAskLila: (prompt: string) => void;
  onAssignBot: (botName: string, prompt: string) => void;
}) {
  const scopeById = useMemo(
    () => new Map(scopes.map((s) => [s.id, s])),
    [scopes],
  );

  // Pass 1: infer bracket signatures (e.g. "[chakie]: ...") for unresolved numeric IDs
  const inferredSignatures = useMemo(() => {
    const map: Record<string, string> = {};
    for (const ev of events) {
      const rawToken = extractRawSenderToken(ev.author);
      if (!isNumericIdentity(rawToken)) continue;
      const bare = rawToken.replace(/^\+/, "");
      if (contactNames[bare] && !isNumericIdentity(contactNames[bare]!)) continue;
      const cleanBody = ev.body.replace(/^\[@我\]\s*/, "");
      const { signature } = extractBracketSignature(cleanBody);
      if (signature) {
        map[bare] = signature;
      }
    }
    return map;
  }, [contactNames, events]);

  // Combined contact map (explicit contact names > inferred signatures)
  const effectiveContactNames = useMemo(
    () => ({ ...inferredSignatures, ...contactNames }),
    [contactNames, inferredSignatures],
  );

  // Build complete threads from ALL WhatsApp events (preserves chat context during search)
  const allThreads = useMemo<WhatsAppChatThread[]>(() => {
    const now = new Date();
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        isGroup: boolean;
        messages: WhatsAppMessageItem[];
        undigestedCount: number;
        urgentCount: number;
      }
    >();

    for (const ev of events) {
      const scope = ev.scopeId ? scopeById.get(ev.scopeId) : undefined;
      const isWildcardScope =
        scope?.detail === "*" || scope?.scopeType === "all";
      const extractedJid = (() => {
        if (!ev.externalId?.startsWith("wa:")) return null;
        const secondColon = ev.externalId.indexOf(":", 3);
        return secondColon > 3 ? ev.externalId.slice(3, secondColon) : null;
      })();
      const scopeName =
        !isWildcardScope && scope?.name
          ? resolveContactIdsInText(scope.name, effectiveContactNames)
          : undefined;
      const { chatLabel, senderName, rawSenderId, isGroupAuthor } = parseWhatsAppAuthor(
        ev.author,
        effectiveContactNames,
        scopeName,
      );
      const isGroup = extractedJid
        ? extractedJid.endsWith("@g.us")
        : Boolean(!isWildcardScope && scope?.detail?.endsWith("@g.us")) ||
          isGroupAuthor ||
          Boolean(ev.title && ev.title !== ev.body.slice(0, 60));

      const chatId = extractedJid
        ? `wa:${extractedJid}`
        : !isWildcardScope && ev.scopeId
          ? ev.scopeId
          : `wa-chat:${chatLabel}`;
      const threadId = JSON.stringify([ev.accountId ?? scope?.accountId, chatId]);
      const threadName =
        scopeName ||
        (extractedJid && ev.title
          ? resolveContactIdsInText(ev.title, effectiveContactNames)
          : chatLabel);

      const parsedMs = ev.occurredAt ? Date.parse(ev.occurredAt) : Number.NaN;
      const timeMs = Number.isFinite(parsedMs) ? parsedMs : 0;
      const dateObj = timeMs > 0 ? new Date(timeMs) : now;

      const resolvedBody = resolveContactIdsInText(ev.body, effectiveContactNames);
      const mentionsMe = resolvedBody.startsWith("[@我]");
      const withoutMention = mentionsMe
        ? resolvedBody.replace(/^\[@我\]\s*/, "")
        : resolvedBody;
      const { signature, cleanBody } = extractBracketSignature(withoutMention);

      // Prefer inferred signature if senderName is still numeric; strip duplicate "[name]: " prefix from bubble
      const finalSenderName =
        isNumericIdentity(senderName) && signature ? signature : senderName;
      const displayBody =
        signature &&
        finalSenderName.toLowerCase() === signature.toLowerCase()
          ? cleanBody
          : withoutMention;

      const entry = map.get(threadId) ?? {
        id: threadId,
        name: threadName,
        isGroup,
        messages: [],
        undigestedCount: 0,
        urgentCount: 0,
      };
      if (isGroup) entry.isGroup = true;
      if (!ev.digested) entry.undigestedCount += 1;
      if (ev.urgent || mentionsMe) entry.urgentCount += 1;

      entry.messages.push({
        event: ev,
        rawSenderId,
        senderName: finalSenderName,
        isNumericFallback: isNumericIdentity(finalSenderName),
        isFromMe: isSelfSender(finalSenderName),
        mentionsMe,
        displayBody,
        timeMs,
        clockTime: timeMs > 0 ? clockFormat.format(dateObj) : ev.time,
        dateKey: dateObj.toDateString(),
        dateLabel: formatDateLabel(dateObj, now),
      });
      map.set(threadId, entry);
    }

    const result: WhatsAppChatThread[] = [];
    for (const entry of map.values()) {
      entry.messages.sort((a, b) => a.timeMs - b.timeMs);
      const latest = entry.messages[entry.messages.length - 1]!;
      const firstUndigestedIndex = entry.messages.findIndex(
        (m) => !m.event.digested,
      );
      result.push({
        id: entry.id,
        name: entry.name,
        isGroup: entry.isGroup,
        messages: entry.messages,
        latestTimeMs: latest.timeMs,
        latestClock: latest.clockTime,
        latestPreview: latest.displayBody,
        latestSender: latest.senderName,
        undigestedCount: entry.undigestedCount,
        urgentCount: entry.urgentCount,
        firstUndigestedIndex,
      });
    }

    return result.sort((a, b) => b.latestTimeMs - a.latestTimeMs);
  }, [effectiveContactNames, events, scopeById]);

  const spaceId = useActiveSpace().id;
  const position = `${spaceId}:whatsapp:`;
  const listRef = useFeedScroll(position + "list");
  const [searchQuery, setSearchQuery] = useSessionValue(position + "searchQuery", "");
  const [onlyUndigestedThreads, setOnlyUndigestedThreads] = useSessionValue(
    position + "onlyUndigestedThreads",
    false,
  );
  const [selectedThreadId, setSelectedThreadId] = useSessionValue<string | null>(
    position + "selectedThreadId",
    null,
  );
  const [mobileShowChat, setMobileShowChat] = useSessionValue(position + "mobileShowChat", false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement>(null);
  const matchRef = useRef<HTMLDivElement>(null);

  const q = searchQuery.trim().toLowerCase();

  const visibleThreads = useMemo(() => {
    return allThreads.filter((thread) => {
      if (onlyUndigestedThreads && thread.undigestedCount === 0) return false;
      if (!q) return true;
      if (thread.name.toLowerCase().includes(q)) return true;
      return thread.messages.some(
        (m) =>
          m.displayBody.toLowerCase().includes(q) ||
          m.senderName.toLowerCase().includes(q),
      );
    });
  }, [allThreads, onlyUndigestedThreads, q]);

  useEffect(() => {
    if (selectedThreadId && !allThreads.some(thread => thread.id === selectedThreadId)) {
      setSelectedThreadId(null);
      toast.add({title:"原会话已不在当前列表中，已返回可用的会话",type:"info"});
    }
  }, [selectedThreadId, allThreads, setSelectedThreadId]);

  const activeThread =
    visibleThreads.find((t) => t.id === selectedThreadId) ??
    visibleThreads[0] ??
    null;

  const [replyIntent, setReplyIntent] = useDraft(
    "wa-reply:" + spaceId + ":" + activeThread?.id,
    "",
  );
  const lastMatchedMsgId = useMemo(() => {
    if (!q || !activeThread) return null;
    for (let i = activeThread.messages.length - 1; i >= 0; i--) {
      const m = activeThread.messages[i]!;
      if (
        m.displayBody.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q)
      ) {
        return m.event.id;
      }
    }
    return null;
  }, [activeThread, q]);

  useEffect(() => {
    if (lastMatchedMsgId && matchRef.current) {
      matchRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    scrollEndRef.current?.scrollIntoView({ behavior: "instant" });
  }, [activeThread?.id, activeThread?.messages.length, lastMatchedMsgId]);

  const copyText = (id: string, text: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedId(id);
        toast.add({ title: "已复制消息", type: "success" });
        window.setTimeout(() => {
          setCopiedId((curr) => (curr === id ? null : curr));
        }, 1400);
      })
      .catch(() => undefined);
  };

  const handleDraftReply = () => {
    if (!activeThread) return;
    const intent = replyIntent.trim();
    if (intent) {
      onAskLila(
        `请结合 WhatsApp「${activeThread.name}」最近的聊天内容，起草自然简洁的英文回复，附繁体中文对照，我会自行复制发送。要点为${intent}`,
      );
      setReplyIntent("");
    } else {
      onAskLila(
        `请结合 WhatsApp「${activeThread.name}」最近的聊天内容，起草自然简洁的英文回复，附繁体中文对照，我会自行复制发送。`,
      );
    }
  };

  const undigestedThreadsTotal = allThreads.filter(
    (t) => t.undigestedCount > 0,
  ).length;

  const hasUnresolvedNumericSenders = Boolean(
    activeThread?.messages.some((m) => m.isNumericFallback && m.rawSenderId),
  );

  if (allThreads.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
        暂无 WhatsApp 聊天记录。
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left: Conversations List */}
      <aside
        className={cn(
          "flex min-h-0 w-full shrink-0 flex-col border-r border-border bg-surface/50 @min-[43rem]/feed:w-[260px]",
          mobileShowChat ? "hidden @min-[43rem]/feed:flex" : "flex",
        )}
      >
        <div className="flex shrink-0 flex-col gap-2 border-b border-border p-2.5">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索会话或聊天内容…"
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
          <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
            <span className="text-muted-foreground tabular-nums">
              {visibleThreads.length} 个会话
            </span>
            {undigestedThreadsTotal > 0 && (
              <button
                type="button"
                onClick={() => setOnlyUndigestedThreads((v) => !v)}
                className={cn(
                  "rounded-md px-2 py-0.5 text-xs font-medium transition-colors",
                  onlyUndigestedThreads
                    ? "bg-info/15 text-info-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                仅看未汇总 ({undigestedThreadsTotal})
              </button>
            )}
          </div>
        </div>

        <div ref={listRef} className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          {visibleThreads.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              没有匹配的会话
            </div>
          ) : (
            visibleThreads.map((thread) => {
              const active = activeThread?.id === thread.id;
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => {
                    setSelectedThreadId(thread.id);
                    setMobileShowChat(true);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition-colors",
                    active
                      ? "bg-accent text-accent-foreground"
                      : "hover:bg-muted/60",
                  )}
                >
                  <Avatar className="size-9 shrink-0">
                    <AvatarFallback
                      className={cn(
                        "text-xs font-semibold",
                        thread.isGroup
                          ? "bg-success/15 text-success-foreground"
                          : "bg-background text-foreground ring-1 ring-border",
                      )}
                    >
                      {thread.isGroup ? (
                        <UsersIcon className="size-4" />
                      ) : (
                        getInitial(thread.name)
                      )}
                    </AvatarFallback>
                  </Avatar>

                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {thread.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground/75 tabular-nums">
                        {thread.latestClock}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-muted-foreground">
                        {thread.isGroup ? `${thread.latestSender}：` : ""}
                        {thread.latestPreview}
                      </span>
                      {thread.urgentCount > 0 ? (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-warning/20 px-1.5 text-xs font-medium text-warning-foreground tabular-nums">
                          {thread.urgentCount}
                        </span>
                      ) : thread.undigestedCount > 0 ? (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-success/15 px-1.5 text-xs font-medium text-success-foreground tabular-nums">
                          {thread.undigestedCount}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right: Active Conversation Timeline */}
      {activeThread ? (
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col bg-background",
            mobileShowChat ? "flex" : "hidden @min-[43rem]/feed:flex",
          )}
        >
          {/* Chat Header */}
          <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-4 md:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="size-7 shrink-0 @min-[43rem]/feed:hidden"
                aria-label="返回会话列表"
                onClick={() => setMobileShowChat(false)}
              >
                <ArrowLeftIcon className="size-4" />
              </Button>
              <Avatar className="size-8 shrink-0">
                <AvatarFallback
                  className={cn(
                    "text-xs font-semibold",
                    activeThread.isGroup
                      ? "bg-success/15 text-success-foreground"
                      : "bg-surface text-foreground ring-1 ring-border",
                  )}
                >
                  {activeThread.isGroup ? (
                    <UsersIcon className="size-4" />
                  ) : (
                    getInitial(activeThread.name)
                  )}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-foreground">
                    {activeThread.name}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {activeThread.isGroup ? "群聊" : "私聊"} · {activeThread.messages.length} 条
                  </span>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {hasUnresolvedNumericSenders && onRenameContact && (
                <span className="hidden text-xs text-muted-foreground lg:inline">
                  点号码可备注
                </span>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                onClick={() =>
                  onAskLila(
                    `帮我梳理 WhatsApp「${activeThread.name}」最近的聊天重点、结论和需要我跟进的事项`,
                  )
                }
              >
                <SparklesIcon className="size-3.5" />
                <span>总结此对话</span>
              </Button>
            </div>
          </div>

          {/* Chat Bubbles Stream */}
          <div className="flex-1 overflow-y-auto bg-surface/35 px-5 py-4 md:px-7">
            <div className="mx-auto flex max-w-[680px] flex-col gap-1.5">
              {activeThread.messages.map((msg, idx) => {
                const prev = activeThread.messages[idx - 1];
                const showDateDivider = !prev || prev.dateKey !== msg.dateKey;
                const showUndigestedDivider =
                  activeThread.firstUndigestedIndex > 0 &&
                  idx === activeThread.firstUndigestedIndex;
                const sameSenderAsPrev =
                  !showDateDivider &&
                  !showUndigestedDivider &&
                  prev?.senderName === msg.senderName &&
                  prev?.isFromMe === msg.isFromMe;
                const isSearchHit = Boolean(
                  q &&
                    (msg.displayBody.toLowerCase().includes(q) ||
                      msg.senderName.toLowerCase().includes(q)),
                );
                const isLastHit = msg.event.id === lastMatchedMsgId;
                const isShortInline =
                  !msg.mentionsMe &&
                  !msg.event.urgent &&
                  !msg.displayBody.includes("\n") &&
                  msg.displayBody.length <= 22;

                return (
                  <div
                    key={msg.event.id}
                    ref={isLastHit ? matchRef : undefined}
                    className="flex flex-col gap-1.5"
                  >
                    {showDateDivider && (
                      <div className="my-2.5 flex items-center justify-center">
                        <span className="rounded-full bg-surface px-3 py-0.5 text-xs text-muted-foreground ring-1 ring-border">
                          {msg.dateLabel}
                        </span>
                      </div>
                    )}

                    {showUndigestedDivider && (
                      <div className="my-2 flex items-center gap-2.5">
                        <span className="h-px flex-1 bg-info/30" />
                        <span className="shrink-0 text-xs font-medium text-info-foreground">
                          以下为 {activeThread.undigestedCount} 条未汇总新消息
                        </span>
                        <span className="h-px flex-1 bg-info/30" />
                      </div>
                    )}

                    <div
                      className={cn(
                        "group/bubble flex flex-col",
                        msg.isFromMe ? "items-end" : "items-start",
                        !sameSenderAsPrev &&
                          idx > 0 &&
                          !showDateDivider &&
                          !showUndigestedDivider &&
                          "mt-2",
                      )}
                    >
                      {/* Clickable sender name in group chats (supports inline alias rename) */}
                      {!msg.isFromMe &&
                        activeThread.isGroup &&
                        !sameSenderAsPrev && (
                          <SenderAliasTrigger
                            rawSenderId={msg.rawSenderId}
                            displayName={msg.senderName}
                            isNumericFallback={msg.isNumericFallback}
                            toneClass={hashSenderTone(msg.senderName)}
                            onRename={onRenameContact}
                          />
                        )}

                      {/* Bubble with floating outside actions */}
                      <div className="relative max-w-[78%]">
                        <div
                          className={cn(
                            "select-text rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-2xs",
                            msg.isFromMe
                              ? "rounded-br-sm bg-success/15 text-foreground ring-1 ring-success/25"
                              : "rounded-bl-sm bg-background text-foreground ring-1 ring-border",
                            msg.mentionsMe && "ring-1 ring-warning/60",
                            isSearchHit && "ring-2 ring-info/70",
                          )}
                        >
                          {isShortInline ? (
                            <div className="flex items-end gap-2.5">
                              <span className="break-words">{msg.displayBody}</span>
                              <span className="shrink-0 text-xs leading-none text-muted-foreground/75 tabular-nums">
                                {msg.clockTime}
                              </span>
                            </div>
                          ) : (
                            <>
                              {(msg.mentionsMe || msg.event.urgent) && (
                                <div className="mb-1 flex items-center gap-1.5">
                                  {msg.mentionsMe && (
                                    <Badge
                                      variant="secondary"
                                      className="h-5 rounded-md bg-warning/15 px-1.5 text-xs font-medium text-warning-foreground"
                                    >
                                      @了我
                                    </Badge>
                                  )}
                                  {msg.event.urgent && (
                                    <Badge
                                      variant="secondary"
                                      className="h-5 rounded-md bg-warning/15 px-1.5 text-xs font-medium text-warning-foreground"
                                    >
                                      重要提醒
                                    </Badge>
                                  )}
                                </div>
                              )}

                              <p className="whitespace-pre-wrap break-words">
                                {msg.displayBody}
                              </p>

                              <div className="mt-1 flex items-center justify-end text-xs text-muted-foreground/75 tabular-nums">
                                <span>{msg.clockTime}</span>
                              </div>
                            </>
                          )}
                        </div>

                        {/* Floating hover toolbar with seamless bridge padding (no hover gap flicker) */}
                        <div
                          className={cn(
                            "pointer-events-none absolute bottom-1 opacity-0 transition-opacity group-hover/bubble:pointer-events-auto group-hover/bubble:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100",
                            msg.isFromMe
                              ? "right-full pr-1.5"
                              : "left-full pl-1.5",
                          )}
                        >
                          <div className="flex items-center gap-0.5 rounded-lg bg-popover/95 p-0.5 shadow-xs ring-1 ring-border">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                            title="引用追问"
                            aria-label="引用追问"
                            onClick={() =>
                              onQuote(
                                `WhatsApp · ${activeThread.name} (${msg.senderName})`,
                                msg.displayBody,
                              )
                            }
                          >
                            <MessageSquareIcon className="size-3.5" />
                          </Button>
                          {workerBots.length > 0 && (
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
                              <DropdownMenuContent align="start">
                                {workerBots.map((bot) => (
                                  <DropdownMenuItem
                                    key={bot.id}
                                    className="gap-2 text-sm"
                                    onClick={() =>
                                      onAssignBot(
                                        bot.name,
                                        `@${bot.name} 请帮我跟进 WhatsApp「${activeThread.name}」里 ${msg.senderName} 发的消息：「${msg.displayBody.slice(0, 140)}」`,
                                      )
                                    }
                                  >
                                    <span className="font-medium">
                                      交给 {bot.name}
                                    </span>
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                            title="复制"
                            aria-label="复制消息"
                            onClick={() => copyText(msg.event.id, msg.displayBody)}
                          >
                            {copiedId === msg.event.id ? (
                              <CheckIcon className="size-3.5 text-success-foreground" />
                            ) : (
                              <CopyIcon className="size-3.5" />
                            )}
                          </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={scrollEndRef} />
            </div>
          </div>

          {/* Bottom: Ask Lila to draft a reply (always human-in-the-loop) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleDraftReply();
            }}
            className="flex shrink-0 items-center gap-2 border-t border-border bg-background px-4 py-2.5"
          >
            <span
              className="max-w-32 truncate text-xs text-muted-foreground"
              title={activeThread.name}
            >
              回复 {activeThread.name}
            </span>
            <Input
              aria-label={"回复 " + activeThread.name}
              value={replyIntent}
              onChange={(e) => setReplyIntent(e.target.value)}
              placeholder="输入回复要点，转到主对话让 Lila 起草…"
              className="h-9 flex-1 rounded-lg bg-surface text-sm"
            />
            <Button
              type="submit"
              size="sm"
              title="在主对话中起草英文回复，复制到 WhatsApp 发送"
              className="h-9 shrink-0 gap-1.5 rounded-lg px-3.5 text-xs"
            >
              <SendIcon className="size-3.5" />
              <span>去对话起草</span>
            </Button>
          </form>
        </div>
      ) : (
        <div className="hidden flex-1 items-center justify-center text-sm text-muted-foreground @min-[43rem]/feed:flex">
          选择左侧会话查看聊天记录
        </div>
      )}
    </div>
  );
}
