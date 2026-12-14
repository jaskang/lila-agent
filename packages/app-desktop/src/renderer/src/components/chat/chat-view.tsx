import { selectRightClosed } from "@/store/workspace-store";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CopyIcon,
  KeyRoundIcon,
  PencilIcon,
  PlugIcon,
  PlusIcon,
  QuoteIcon,
  RotateCwIcon,
  SparklesIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { ActionCard } from "@/components/chat/action-card";
import { MessageAttachmentsList } from "@/components/chat/attachment-preview";
import { DigestSection } from "@/components/chat/digest-section";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { PromptComposer } from "@/components/chat/prompt-composer";
import { WelcomeSetup } from "@/components/chat/welcome-setup";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  useMessageScroller,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import {
  Trace,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import {
  extractWhatsAppContactNames,
  resolveContactIdsInText,
} from "@/lib/contact-display";
import { cn } from "@/lib/utils";
import {
  selectLeadProvider,
  type ThreadMessage,
  useActiveSpace,
  useWorkspaceStore,
} from "@/store/workspace-store";

const dayFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" });

// Notify the scroller of explicit navigation so its follow mode won't return to the last turn.
function MessageJump({ target }: { target: string | null }) {
  const { scrollToMessage } = useMessageScroller();
  useLayoutEffect(() => {
    if (!target) return;
    const el = document.getElementById(target);
    const id = el?.closest<HTMLElement>("[data-thread-id]")?.dataset.threadId;
    if (!id || !el) return;
    scrollToMessage(id, { align: "center", behavior: "instant" });
    // A long answer can contain several cards. Reveal the specific decision within it.
    if (target.startsWith("card-"))
      el.scrollIntoView({
        block: el.offsetHeight > window.innerHeight / 2 ? "start" : "center",
        behavior: "instant",
      });
  }, [target, scrollToMessage]);
  return null;
}

export function ChatView() {
  const space = useActiveSpace();
  const activeTopic = useWorkspaceStore((s) => s.activeTopic);
  const rightClosed = useWorkspaceStore(selectRightClosed);
  const highlightedElementId = useWorkspaceStore((s) => s.highlightedElementId);
  const setActiveTopic = useWorkspaceStore((s) => s.setActiveTopic);
  const toggleRight = useWorkspaceStore((s) => s.toggleRight);
  const jumpToElement = useWorkspaceStore((s) => s.jumpToElement);
  const setView = useWorkspaceStore((s) => s.setView);
  const openTaskSheet = useWorkspaceStore((s) => s.openTaskSheet);
  const fillComposer = useWorkspaceStore((s) => s.fillComposer);
  const setComposerQuote = useWorkspaceStore((s) => s.setComposerQuote);
  const openMemoriesView = useWorkspaceStore((s) => s.openMemoriesView);
  const openSpaceSettings = useWorkspaceStore((s) => s.openSpaceSettings);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const resolvingPendingIds = useWorkspaceStore((s) => s.resolvingPendingIds);
  const updatePendingDraft = useWorkspaceStore((s) => s.updatePendingDraft);
  const updatePendingPrTitle = useWorkspaceStore((s) => s.updatePendingPrTitle);
  const updatePendingField = useWorkspaceStore((s) => s.updatePendingField);
  const resolvePending = useWorkspaceStore((s) => s.resolvePending);
  const retryMessage = useWorkspaceStore((s) => s.retryMessage);
  const updateMessageTopic = useWorkspaceStore((s) => s.updateMessageTopic);
  const hasSettings = useWorkspaceStore((s) => s.modelSettings !== null);
  const leadProvider = useWorkspaceStore(selectLeadProvider);
  const verification = useWorkspaceStore((s) => s.leadVerification);

  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [expandedUserMsgs, setExpandedUserMsgs] = useState<Record<string, boolean>>({});

  const pendingList = space.pendingItems.filter((p) => p.status === "pending");
  const isHydrating = space.hydrated === false;

  const contactNames = useMemo(
    () => extractWhatsAppContactNames(connectorAccounts),
    [connectorAccounts],
  );
  const topicTrigger = useRef<HTMLButtonElement>(null);

  const topicObj =
    space.topics.find((t) => t.id === activeTopic) ?? space.topics[0]!;
  const isFiltered = activeTopic !== "all";
  const hasMultipleTopics = space.topics.length > 2;
  const modelReady = !hasSettings || Boolean(leadProvider?.hasSecret);
  const scopeReady = space.scopes.some((s) => s.enabled && s.icon !== "folder");
  const memoryReady = space.memories.length > 0;
  const leadBot =
    space.bots.find((b) => b.isLead ?? b.id.startsWith("lead")) ?? space.bots[0];
  const leadAvatar = leadBot?.avatar || "L";
  const workerBots = space.bots.filter(
    (b) => !(b.isLead ?? b.id.startsWith("lead")),
  );

  const copyMessageText = (msgId: string, text: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedMsgId(msgId);
        toast.add({ title: "已复制内容", type: "success" });
        window.setTimeout(() => {
          setCopiedMsgId((curr) => (curr === msgId ? null : curr));
        }, 1600);
      })
      .catch(() => undefined);
  };

  const quoteMessage = (label: string, text: string, sourceId?: string) => {
    const trimmed = text.trim();
    const snippet = trimmed.slice(0, 140).replace(/\n+/g, " ");
    setComposerQuote({
      label,
      snippet: `${snippet}${trimmed.length > 140 ? "…" : ""}`,
      fullText: trimmed,
      ...(sourceId ? { sourceId, sourceKind: "message" as const } : {}),
    });
  };

  const visibleMessages = space.messages.filter((m) => {
    if (!isFiltered) return true;
    if (m.kind === "digest") return m.sections.some((section) => section.topic === activeTopic);
    return m.topic === activeTopic;
  });

  // The Core snapshot keeps all open requests but only the last 200 messages.
  // Render older requests independently so they remain actionable after reload.
  const loadedApprovals = new Set(
    space.messages.flatMap((m) => (m.kind === "approval" ? [m.pendingId] : [])),
  );
  const receiptId = useWorkspaceStore((s) => s.detachedReceiptId);
  const olderApprovals = space.pendingItems.filter(
    (item) =>
      (item.status === "pending" || item.id === receiptId) &&
      !loadedApprovals.has(item.id) &&
      (!isFiltered || item.topic === activeTopic),
  );
  for (const item of olderApprovals) {
    visibleMessages.push({
      kind: "approval",
      id: "older-" + item.id,
      topic: item.topic ?? "all",
      pendingId: item.id,
    });
  }
  const lastLeadMsgId = useMemo(() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i]?.kind === "lead") return visibleMessages[i]!.id;
    }
    return null;
  }, [visibleMessages]);

  const today = new Date();
  const datedMessages = visibleMessages.flatMap<ThreadMessage | { kind: "date"; id: string; label: string }>((message, index) => {
    const date = message.createdAt ? new Date(message.createdAt) : today;
    const previousTime = visibleMessages[index - 1]?.createdAt;
    const previousDate = previousTime ? new Date(previousTime) : today;
    if (index > 0 && date.toDateString() === previousDate.toDateString()) {
      return [message];
    }
    return [
      {
        kind: "date" as const,
        id: `date-${message.id}`,
        label: date.toDateString() === today.toDateString() ? "今天" : dayFormat.format(date),
      },
      message,
    ];
  });

  const attachedApprovalsByLeadId = new Map<
    string,
    Array<Extract<ThreadMessage, { kind: "approval" }>>
  >();
  const embeddedApprovalMsgIds = new Set<string>();
  for (let i = 0; i < datedMessages.length; i += 1) {
    const item = datedMessages[i]!;
    if (item.kind !== "lead") continue;
    const attached: Array<Extract<ThreadMessage, { kind: "approval" }>> = [];
    let j = i + 1;
    while (j < datedMessages.length) {
      const next = datedMessages[j]!;
      if (next.kind !== "approval" || next.id.startsWith("older-")) break;
      if (space.pendingItems.some((p) => p.id === next.pendingId)) {
        attached.push(next);
        embeddedApprovalMsgIds.add(next.id);
      }
      j += 1;
    }
    if (attached.length > 0) {
      attachedApprovalsByLeadId.set(item.id, attached);
    }
  }

  const [moreExamples, setMoreExamples] = useState(false);
  const starterPrompts = [
    scopeReady ? "帮我梳理今天最需要优先处理的三件事" : "帮我给下面的待办排个优先级：",
    "记住一条偏好：回复尽量简短，先给结论再列要点",
    ...(scopeReady
      ? ["查一下已绑定数据源最近的更新，给我做份简报"]
      : ["如何把本地代码目录或外部工具接入这个空间？"]),
  ];

  const retryFailedActionCard = (pendingItem: (typeof space.pendingItems)[number]) => {
    const details = [
      pendingItem.prTitle ? `标题：${pendingItem.prTitle}` : "",
      pendingItem.draft ? `内容：${pendingItem.draft}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    fillComposer(
      `刚才「${pendingItem.title}」执行失败${pendingItem.executionError ? `（${pendingItem.executionError}）` : ""}，请帮我核对参数并重新发起一次确认：\n${details}`.trim(),
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Main Pane Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <span className="min-w-0 truncate text-base font-semibold tracking-tight text-foreground" title={space.name}>
          {space.name}
        </span>

        <div className="flex shrink-0 items-center gap-1">
          <Select
            value={activeTopic}
            onValueChange={(topic) => {
              if (topic === "__manage_topics__") {
                openSpaceSettings("general");
                return;
              }
              if (topic) setActiveTopic(topic);
            }}
          >
            <SelectTrigger
              ref={topicTrigger}
              size="sm"
              aria-label="按主题筛选"
              className={cn("max-w-44", isFiltered && "text-info-foreground")}
            >
              <SelectValue>
                {isFiltered && <StatusDot tone={topicObj.dot} />}
                <span className="truncate">{isFiltered ? topicObj.name : "全部主题"}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              <SelectGroup>
                {space.topics.map((topic) => (
                  <SelectItem key={topic.id} value={topic.id}>
                    {topic.id !== "all" && <StatusDot tone={topic.dot} />}
                    {topic.name}
                  </SelectItem>
                ))}
                <SelectItem value="__manage_topics__" className="text-muted-foreground">
                  <PlusIcon className="size-3.5" />
                  <span>管理 / 新建主题…</span>
                </SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          {isFiltered && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="清除主题筛选"
              onClick={() => {
                setActiveTopic("all");
                topicTrigger.current?.focus();
              }}
            >
              <XIcon />
            </Button>
          )}
        </div>
      </div>

      {/* Sticky pending banner when right pane is collapsed */}
      {rightClosed && pendingList.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-2 bg-warning/10 px-5 py-1.5 text-xs text-warning-foreground shadow-[inset_0_-1px_0_var(--border)]">
          <button
            type="button"
            onClick={() => {
              const first = pendingList[0]!;
              jumpToElement(`card-${first.id}`, {
                clearTopic: activeTopic !== "all" && first.topic !== activeTopic,
              });
            }}
            className="flex min-w-0 items-center gap-2 text-left hover:underline"
          >
            <StatusDot tone="warning" pulse />
            <span className="truncate font-medium">
              有 {pendingList.length} 项待我拍板：{pendingList[0]!.shortTitle}
            </span>
          </button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 shrink-0 px-2 text-xs text-warning-foreground hover:bg-warning/15 hover:text-warning-foreground"
            onClick={toggleRight}
          >
            展开右侧栏
          </Button>
        </div>
      )}

      {/* Conversation Thread powered by shadcn MessageScroller */}
      <MessageScrollerProvider autoScroll>
        <MessageJump target={highlightedElementId} />
        <MessageScroller className="flex-1">
          <MessageScrollerViewport className="px-6 py-5">
            <MessageScrollerContent className="mx-auto max-w-[700px] gap-[22px]">
              {isHydrating ? (
                <MessageScrollerItem messageId="hydrating-skeleton">
                  <div className="flex flex-col gap-5 py-6">
                    <div className="flex items-start gap-2.5">
                      <Skeleton className="size-[22px] shrink-0 rounded-full" />
                      <div className="flex flex-1 flex-col gap-2">
                        <Skeleton className="h-3.5 w-28" />
                        <Skeleton className="h-4 w-full max-w-[460px]" />
                        <Skeleton className="h-4 w-3/4 max-w-[360px]" />
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <Skeleton className="h-10 w-56 rounded-2xl" />
                    </div>
                    <div className="flex items-start gap-2.5">
                      <Skeleton className="size-[22px] shrink-0 rounded-full" />
                      <div className="flex flex-1 flex-col gap-2">
                        <Skeleton className="h-3.5 w-24" />
                        <Skeleton className="h-16 w-full max-w-[520px] rounded-xl" />
                      </div>
                    </div>
                  </div>
                </MessageScrollerItem>
              ) : visibleMessages.length === 0 ? (
                <MessageScrollerItem messageId="empty-space">
                  {isFiltered ? (
                    <div className="my-12 flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-8 text-center">
                      <Avatar className="size-9">
                        <AvatarFallback className="bg-primary text-sm font-semibold text-primary-foreground">
                          {leadAvatar}
                        </AvatarFallback>
                      </Avatar>
                      <div className="space-y-1">
                        <div className="text-base font-semibold text-foreground">
                          「{topicObj.name}」暂无消息
                        </div>
                        <p className="max-w-[420px] text-xs leading-relaxed text-muted-foreground">
                          可以直接在下方开始该主题的对话，或切换回全部主题查看历史记录。
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-1 h-7 rounded-lg px-3 text-xs"
                        onClick={() => setActiveTopic("all")}
                      >
                        查看全部主题
                      </Button>
                    </div>
                  ) : !modelReady ? (
                    <WelcomeSetup />
                  ) : (
                    <div className="my-8 flex flex-col gap-4 rounded-2xl bg-surface p-6">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-10">
                          <AvatarFallback className="bg-primary text-sm font-semibold text-primary-foreground">
                            {leadAvatar}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="text-base font-semibold text-foreground">
                            欢迎来到「{space.name}」
                          </div>
                          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                            这里不需要新建会话：你可以直接交代任务、让我记住习惯，或接入外部工具一起打理。
                          </p>
                        </div>
                      </div>

                      {/* Onboarding progress checklist */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <button
                          type="button"
                          onClick={() => openAppSettings("models")}
                          className="flex items-center gap-2 rounded-xl bg-background px-3 py-2.5 text-left text-xs ring-1 ring-border transition-colors hover:bg-accent/60"
                        >
                          <span className={cn(
                            "inline-flex size-5 shrink-0 items-center justify-center rounded-full",
                            verification === "verified" ? "bg-success/15 text-success-foreground" : "bg-muted text-muted-foreground",
                          )}>
                            {verification === "verified" ? <CheckIcon className="size-3" /> : <KeyRoundIcon className="size-3" />}
                          </span>
                          <span className="font-medium text-foreground">
                            {verification === "verified" ? "对话模型已验证"
                              : verification === "untested" ? "密钥已保存，未验证"
                              : verification === "failed" ? "验证失败，检查设置"
                              : "对话模型设置"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setView("scopes")}
                          className="flex items-center justify-between gap-2 rounded-xl bg-background px-3 py-2.5 text-left text-xs ring-1 ring-border transition-colors hover:bg-accent/60"
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={cn(
                                "inline-flex size-5 shrink-0 items-center justify-center rounded-full",
                                scopeReady
                                  ? "bg-success/15 text-success-foreground"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              {scopeReady ? <CheckIcon className="size-3" /> : <PlugIcon className="size-3" />}
                            </span>
                            <span className="font-medium text-foreground">
                              {scopeReady ? "已接入外部连接" : "连接第一个工具"}
                            </span>
                          </span>
                          {!scopeReady && <ArrowRightIcon className="size-3.5 text-muted-foreground" />}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            fillComposer("请帮我记住：回复尽量简短，先给结论再列要点")
                          }
                          className="flex items-center justify-between gap-2 rounded-xl bg-background px-3 py-2.5 text-left text-xs ring-1 ring-border transition-colors hover:bg-accent/60"
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={cn(
                                "inline-flex size-5 shrink-0 items-center justify-center rounded-full",
                                memoryReady
                                  ? "bg-success/15 text-success-foreground"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              {memoryReady ? <CheckIcon className="size-3" /> : <SparklesIcon className="size-3" />}
                            </span>
                            <span className="font-medium text-foreground">
                              {memoryReady ? "已沉淀空间记忆" : "让我记住一件事"}
                            </span>
                          </span>
                          {!memoryReady && <ArrowRightIcon className="size-3.5 text-muted-foreground" />}
                        </button>
                      </div>

                      {/* Starter prompts */}
                      <div className="flex flex-col gap-1.5">
                        <div className="text-xs font-medium text-muted-foreground">
                          可以直接这样开始
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {starterPrompts.slice(0, moreExamples ? undefined : 1).map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              onClick={() => fillComposer(prompt)}
                              className="min-h-8 rounded-lg bg-background px-3 py-1.5 text-left text-xs text-muted-foreground ring-1 ring-border transition-colors hover:bg-accent hover:text-foreground"
                            >
                              {prompt}
                            </button>
                          ))}
                          <Button
                            variant="ghost"
                            size="xs"
                            aria-expanded={moreExamples}
                            onClick={() => setMoreExamples((value) => !value)}
                          >
                            {moreExamples ? "收起" : "更多示例"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </MessageScrollerItem>
              ) : null}

              {datedMessages.map((msg) => {
                if (msg.kind === "date") {
                  return (
                    <MessageScrollerItem key={msg.id} data-thread-id={msg.id} messageId={msg.id}>
                      <Marker variant="separator" className="text-xs">
                        <MarkerContent>{msg.label}</MarkerContent>
                      </Marker>
                    </MessageScrollerItem>
                  );
                }

                if (msg.kind === "digest") {
                  const sections =
                    activeTopic === "all"
                      ? msg.sections
                      : msg.sections.filter((sec) => sec.topic === activeTopic);
                  if (sections.length === 0) return null;

                  return (
                    <MessageScrollerItem key={msg.id} data-thread-id={msg.id} messageId={msg.id}>
                      <div
                        id={`msg-${msg.id}`}
                        className={cn(
                          "flex flex-col gap-2 rounded-2xl",
                          highlightedElementId === `msg-${msg.id}` &&
                            "lila-arrive-highlight",
                        )}
                      >
                        <MessageHeader className="gap-2 px-0">
                          <span className="flex items-center gap-2">
                            <Avatar size="sm" className="size-6">
                              <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">
                                {leadAvatar}
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-sm font-semibold text-foreground">
                              {msg.author}
                            </span>
                            <Badge
                              variant="secondary"
                              className="h-5 rounded-md bg-muted px-2 text-xs font-medium text-muted-foreground"
                            >
                              {msg.tag}
                            </Badge>
                          </span>
                        </MessageHeader>

                        <div className="flex flex-col gap-1.5 pl-8">
                          <DigestSection
                            title={
                              msg.tag && msg.tag !== "定时简报"
                                ? `${msg.tag} · ${msg.time}`
                                : `跨系统事务简报 · ${msg.time}`
                            }
                            filtered={isFiltered}
                            summary={msg.summary}
                            sources={msg.sources}
                            sections={sections}
                            archivedCount={msg.archivedCount}
                            totalCount={msg.totalCount}
                            workerBots={workerBots}
                            onAskTopic={(prompt) => fillComposer(prompt)}
                            onQuoteItem={(label, snippet) =>
                              setComposerQuote({ label, snippet })
                            }
                            onAssignBot={(_botName, prompt) =>
                              fillComposer(prompt)
                            }
                            onViewFeed={() => setView("feed")}
                          />
                          <MessageFooter className="flex items-center gap-1.5 px-0 text-xs font-normal text-muted-foreground/75 tabular-nums">
                            <span>{msg.time}</span>
                          </MessageFooter>
                        </div>
                      </div>
                    </MessageScrollerItem>
                  );
                }

                if (msg.kind === "user") {
                  const msgTopicObj = space.topics.find((t) => t.id === msg.topic);
                  const hasText = msg.content.trim().length > 0;
                  const attachments = msg.attachments ?? [];
                  const lineCount = msg.content.split("\n").length;
                  const isLongUserMsg = lineCount > 12 || msg.content.length > 600;
                  const isExpanded = Boolean(expandedUserMsgs[msg.id]);
                  return (
                    <MessageScrollerItem
                      key={msg.id}
                      data-thread-id={msg.id}
                      messageId={msg.id}
                      scrollAnchor
                    >
                      <Message align="end" id={`msg-${msg.id}`} className="group/msg">
                        <MessageContent className="gap-1.5">
                          {attachments.length > 0 && (
                            <MessageAttachmentsList
                              attachments={attachments}
                              align="end"
                            />
                          )}
                          {hasText && (
                            <Bubble
                              variant="tinted"
                              align="end"
                              className="max-w-[72%]"
                            >
                              <BubbleContent className="select-text rounded-[14px_14px_4px_14px] px-3.5 py-2.5 text-sm leading-[1.65]">
                                <div
                                  className={cn(
                                    "whitespace-pre-wrap break-words",
                                    isLongUserMsg && !isExpanded && "line-clamp-[10]",
                                  )}
                                >
                                  {msg.content}
                                </div>
                                {isLongUserMsg && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedUserMsgs((prev) => ({
                                        ...prev,
                                        [msg.id]: !isExpanded,
                                      }))
                                    }
                                    className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                                  >
                                    {isExpanded ? (
                                      <>
                                        <ChevronUpIcon className="size-3" />
                                        <span>收起内容</span>
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDownIcon className="size-3" />
                                        <span>展开全部（共 {lineCount} 行）</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </BubbleContent>
                            </Bubble>
                          )}
                          <MessageFooter className="flex items-center justify-end gap-1.5 px-0.5 text-xs font-normal text-muted-foreground/75 tabular-nums">
                            {hasText && (
                              <span className="inline-flex items-center gap-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                  aria-label="编辑并重发"
                                  title="填入输入框重新编辑"
                                  onClick={() => fillComposer(msg.content)}
                                >
                                  <PencilIcon className="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                  aria-label="引用追问"
                                  title="引用追问"
                                  onClick={() =>
                                    quoteMessage("我的消息", msg.content, msg.id)
                                  }
                                >
                                  <QuoteIcon className="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                  aria-label="复制消息"
                                  title="复制消息"
                                  onClick={() => copyMessageText(msg.id, msg.content)}
                                >
                                  {copiedMsgId === msg.id ? (
                                    <CheckIcon className="size-3.5 text-success-foreground" />
                                  ) : (
                                    <CopyIcon className="size-3.5" />
                                  )}
                                </Button>
                              </span>
                            )}
                            {hasMultipleTopics && msgTopicObj && msgTopicObj.id !== "all" && (
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  render={
                                    <button
                                      type="button"
                                      title="点击纠正归属主题"
                                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                    />
                                  }
                                >
                                  <StatusDot tone={msgTopicObj.dot} />
                                  <span>{msgTopicObj.name}</span>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {space.topics.map((t) => (
                                    <DropdownMenuItem
                                      key={t.id}
                                      className="gap-2 text-sm"
                                      onClick={() =>
                                        updateMessageTopic(
                                          msg.id,
                                          t.id === "all" ? null : t.id,
                                        )
                                      }
                                    >
                                      {t.id !== "all" && <StatusDot tone={t.dot} />}
                                      <span>{t.id === "all" ? "通用（不归属主题）" : t.name}</span>
                                    </DropdownMenuItem>
                                  ))}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                            <span>{msg.time}</span>
                          </MessageFooter>
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  );
                }

                if (msg.kind === "lead") {
                  const msgTopicObj = space.topics.find((t) => t.id === msg.topic);
                  const rawContent = msg.content ?? msg.paragraphs.join("\n\n");
                  const displayContent = resolveContactIdsInText(
                    rawContent,
                    contactNames,
                  );
                  const hasContent = displayContent.trim().length > 0;
                  const isLastLead = msg.id === lastLeadMsgId;
                  const attachedApprovals = attachedApprovalsByLeadId.get(msg.id) ?? [];
                  return (
                    <MessageScrollerItem key={msg.id} data-thread-id={msg.id} messageId={msg.id}>
                      <div id={`msg-${msg.id}`} className="group/msg flex flex-col gap-2">
                        <MessageHeader className="gap-2 px-0">
                          <span className="flex items-center gap-2">
                            <Avatar size="sm" className="size-6">
                              <AvatarFallback className="bg-primary text-xs font-semibold text-primary-foreground">
                                {leadAvatar}
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-sm font-semibold text-foreground" title={msg.modelLabel}>
                              {msg.author}
                            </span>
                            {msg.tag !== "回复" && <Badge
                              variant="secondary"
                              className="h-5 rounded-md bg-muted px-2 text-xs font-medium text-muted-foreground"
                            >
                              {msg.tag}
                            </Badge>}
                          </span>
                        </MessageHeader>

                        <div className="flex min-w-0 flex-col gap-2 pl-8">
                          {msg.error && displayContent && displayContent !== msg.error && (
                            <MarkdownContent content={displayContent} />
                          )}
                          {msg.error ? (
                            <div className="flex flex-col gap-2.5 rounded-xl bg-destructive/10 px-3.5 py-3 text-sm text-destructive-foreground">
                              <div className="flex items-start gap-2">
                                <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                                <p className="select-text wrap-anywhere whitespace-pre-wrap leading-relaxed">
                                  {msg.error}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {(msg.errorCode === "MISSING_API_KEY" || msg.errorCode === "MODEL_AUTH" || msg.errorCode === "MODEL_NETWORK") && (
                                  <Button
                                    size="xs"
                                    variant="secondary"
                                    className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                                    onClick={() => openAppSettings("models")}
                                  >
                                    <KeyRoundIcon className="size-3.5" />
                                    <span>{msg.errorCode === "MODEL_NETWORK" ? "检查网关设置" : "修改 API Key"}</span>
                                  </Button>
                                )}
                                <Button
                                  size="xs"
                                  variant="secondary"
                                  className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                                  onClick={() => retryMessage(msg.id)}
                                >
                                  <RotateCwIcon className="size-3" />
                                  <span>重试生成</span>
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex min-w-0 flex-col gap-2">
                              {hasContent ? (
                                <MarkdownContent content={displayContent} />
                              ) : msg.streaming ? (
                                <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                                  <Spinner className="size-3.5" />
                                  <span>正在思考…</span>
                                </span>
                              ) : null}
                              {msg.streaming && hasContent && (
                                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <Spinner className="size-3" />
                                  <span>输出中…</span>
                                </span>
                              )}
                            </div>
                          )}

                          {(msg.trace || msg.memoryNote) && (
                            <Trace className="pt-0.5">
                              {msg.trace && (
                                <button
                                  type="button"
                                  onClick={() => openTaskSheet(msg.trace?.taskId)}
                                  className="flex w-full! items-center justify-between gap-2.5 rounded-[9px] bg-surface px-3 py-2 text-left transition-colors hover:bg-accent"
                                >
                                  <TraceLine className="w-full justify-between text-sm">
                                    <span className="flex min-w-0 items-center gap-2">
                                      <StatusDot tone={msg.trace.tone} />
                                      <TraceIcon>
                                        <TerminalIcon className="size-3.5" />
                                      </TraceIcon>
                                      <TraceTitle className="font-medium text-foreground">
                                        {msg.trace.bot} · {msg.trace.title}
                                      </TraceTitle>
                                      <TraceDescription className="truncate text-xs">
                                        {msg.trace.desc}
                                      </TraceDescription>
                                    </span>
                                    <TraceIcon className="text-muted-foreground/75">
                                      <ChevronRightIcon className="size-3.5" />
                                    </TraceIcon>
                                  </TraceLine>
                                </button>
                              )}

                              {msg.memoryNote && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openMemoriesView(msg.memoryNote!.memoryId)
                                  }
                                  className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-[7px] bg-surface px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                >
                                  <SparklesIcon className="size-3 shrink-0" />
                                  <span className="truncate">
                                    {msg.memoryNote.text}
                                  </span>
                                  <span className="shrink-0 font-medium text-info-foreground">
                                    查看 / 编辑
                                  </span>
                                </button>
                              )}
                            </Trace>
                          )}

                          {attachedApprovals.length > 0 && (
                            <div className="flex flex-col gap-2 pt-0.5">
                              {attachedApprovals.map((approvalMsg) => {
                                const pendingItem = space.pendingItems.find(
                                  (p) => p.id === approvalMsg.pendingId,
                                );
                                if (!pendingItem) return null;
                                return (
                                  <ActionCard
                                    key={approvalMsg.id}
                                    item={pendingItem}
                                    submitting={Boolean(
                                      resolvingPendingIds[pendingItem.id],
                                    )}
                                    highlighted={
                                      highlightedElementId ===
                                      `card-${pendingItem.id}`
                                    }
                                    onDraftChange={(val) =>
                                      updatePendingDraft(pendingItem.id, val)
                                    }
                                    onPrTitleChange={(val) =>
                                      updatePendingPrTitle(pendingItem.id, val)
                                    }
                                    onFieldChange={(key, val) =>
                                      updatePendingField(pendingItem.id, key, val)
                                    }
                                    onOpenDiff={() =>
                                      openTaskSheet(pendingItem.taskId)
                                    }
                                    onRetryFailed={() =>
                                      retryFailedActionCard(pendingItem)
                                    }
                                    onResolve={(decision, extra) =>
                                      resolvePending(
                                        pendingItem.id,
                                        decision,
                                        extra,
                                      )
                                    }
                                  />
                                );
                              })}
                            </div>
                          )}

                          <MessageFooter className="flex items-center gap-1.5 px-0 text-xs font-normal text-muted-foreground/75 tabular-nums">
                            <span>{msg.time}</span>
                            {hasMultipleTopics && msgTopicObj && msgTopicObj.id !== "all" && (
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  render={
                                    <button
                                      type="button"
                                      title="点击纠正归属主题"
                                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                    />
                                  }
                                >
                                  <StatusDot tone={msgTopicObj.dot} />
                                  <span>{msgTopicObj.name}</span>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start">
                                  {space.topics.map((t) => (
                                    <DropdownMenuItem
                                      key={t.id}
                                      className="gap-2 text-sm"
                                      onClick={() =>
                                        updateMessageTopic(
                                          msg.id,
                                          t.id === "all" ? null : t.id,
                                        )
                                      }
                                    >
                                      {t.id !== "all" && <StatusDot tone={t.dot} />}
                                      <span>{t.id === "all" ? "通用（不归属主题）" : t.name}</span>
                                    </DropdownMenuItem>
                                  ))}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                            {!msg.streaming && !msg.error && hasContent && (
                              <span
                                className={cn(
                                  "inline-flex items-center gap-0.5 transition-opacity",
                                  isLastLead
                                    ? "opacity-100"
                                    : "opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100",
                                )}
                              >
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                  aria-label="复制回复"
                                  title="复制回复"
                                  onClick={() => copyMessageText(msg.id, displayContent)}
                                >
                                  {copiedMsgId === msg.id ? (
                                    <CheckIcon className="size-3.5 text-success-foreground" />
                                  ) : (
                                    <CopyIcon className="size-3.5" />
                                  )}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                  aria-label="引用追问"
                                  title="引用追问"
                                  onClick={() =>
                                    quoteMessage(`${msg.author} 的回复`, displayContent, msg.id)
                                  }
                                >
                                  <QuoteIcon className="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                                  aria-label="重新生成"
                                  title="重新生成"
                                  onClick={() => retryMessage(msg.id)}
                                >
                                  <RotateCwIcon className="size-3.5" />
                                </Button>
                              </span>
                            )}
                          </MessageFooter>
                        </div>
                      </div>
                    </MessageScrollerItem>
                  );
                }

                if (msg.kind === "approval") {
                  if (embeddedApprovalMsgIds.has(msg.id)) return null;
                  const pendingItem = space.pendingItems.find(
                    (p) => p.id === msg.pendingId,
                  );
                  if (!pendingItem) return null;
                  return (
                    <MessageScrollerItem key={msg.id} data-thread-id={msg.id} messageId={msg.id}>
                      <div className="pl-[30px]">
                        {msg.id.startsWith("older-") && (
                          <p className="mb-2 text-xs text-muted-foreground">
                            较早的审批记录 · 原消息未加载
                          </p>
                        )}
                        <ActionCard
                          item={pendingItem}
                          submitting={Boolean(resolvingPendingIds[pendingItem.id])}
                          highlighted={highlightedElementId === `card-${pendingItem.id}`}
                          onDraftChange={(val) =>
                            updatePendingDraft(pendingItem.id, val)
                          }
                          onPrTitleChange={(val) =>
                            updatePendingPrTitle(pendingItem.id, val)
                          }
                          onFieldChange={(key, val) =>
                            updatePendingField(pendingItem.id, key, val)
                          }
                          onOpenDiff={() => openTaskSheet(pendingItem.taskId)}
                          onRetryFailed={() => retryFailedActionCard(pendingItem)}
                          onResolve={(decision, extra) =>
                            resolvePending(pendingItem.id, decision, extra)
                          }
                        />
                      </div>
                    </MessageScrollerItem>
                  );
                }

                return null;
              })}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>

      {/* Bottom Prompt Input (hidden during full-screen first-time WelcomeSetup) */}
      {(modelReady || visibleMessages.length > 0 || isFiltered || isHydrating) && (
        <PromptComposer />
      )}
    </div>
  );
}
