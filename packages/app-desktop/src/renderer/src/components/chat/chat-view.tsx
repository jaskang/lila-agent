import { useMemo, useRef, useState } from "react";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CopyIcon,
  KeyRoundIcon,
  PlugIcon,
  QuoteIcon,
  RotateCwIcon,
  SparklesIcon,
  TagIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { ActionCard } from "@/components/chat/action-card";
import { DigestSection } from "@/components/chat/digest-section";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { PromptComposer } from "@/components/chat/prompt-composer";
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

export function ChatView() {
  const space = useActiveSpace();
  const activeTopic = useWorkspaceStore((s) => s.activeTopic);
  const rightClosed = useWorkspaceStore((s) => s.rightClosed);
  const highlightedElementId = useWorkspaceStore((s) => s.highlightedElementId);
  const setActiveTopic = useWorkspaceStore((s) => s.setActiveTopic);
  const toggleRight = useWorkspaceStore((s) => s.toggleRight);
  const jumpToElement = useWorkspaceStore((s) => s.jumpToElement);
  const setView = useWorkspaceStore((s) => s.setView);
  const openTaskSheet = useWorkspaceStore((s) => s.openTaskSheet);
  const fillComposer = useWorkspaceStore((s) => s.fillComposer);
  const openMemoriesView = useWorkspaceStore((s) => s.openMemoriesView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const resolvingPendingIds = useWorkspaceStore((s) => s.resolvingPendingIds);
  const updatePendingDraft = useWorkspaceStore((s) => s.updatePendingDraft);
  const updatePendingPrTitle = useWorkspaceStore((s) => s.updatePendingPrTitle);
  const resolvePending = useWorkspaceStore((s) => s.resolvePending);
  const retryMessage = useWorkspaceStore((s) => s.retryMessage);
  const updateMessageTopic = useWorkspaceStore((s) => s.updateMessageTopic);
  const hasSettings = useWorkspaceStore((s) => s.modelSettings !== null);
  const leadProvider = useWorkspaceStore(selectLeadProvider);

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
  const modelReady = !hasSettings || Boolean(leadProvider?.hasSecret);
  const scopeReady = space.scopes.some((s) => s.enabled);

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

  const quoteMessage = (text: string) => {
    const snippet = text.trim().slice(0, 140).replace(/\n+/g, " ");
    fillComposer(`针对这段内容：「${snippet}${text.trim().length > 140 ? "…" : ""}」\n`);
  };

  const visibleMessages = space.messages.filter((m) => {
    if (!isFiltered) return true;
    if (m.kind === "digest") return m.sections.some((section) => section.topic === activeTopic);
    return m.topic === activeTopic;
  });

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

  const starterPrompts = [
    "帮我梳理今天最需要优先处理的三件事",
    "记住一条规则：对外发送消息前先给我简洁草稿确认",
    ...(scopeReady
      ? ["查一下已绑定数据源最近的更新，给我做份简报"]
      : ["如何把本地代码目录或外部工具接入这个空间？"]),
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Main Pane Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <span className="text-[13.5px] font-semibold tracking-tight text-foreground">
          {space.name}
        </span>

        <div className="flex min-w-0 items-center gap-1">
          <Select
            value={activeTopic}
            onValueChange={(topic) => { if (topic) setActiveTopic(topic); }}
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
                          L
                        </AvatarFallback>
                      </Avatar>
                      <div className="space-y-1">
                        <div className="text-sm font-semibold text-foreground">
                          「{topicObj.name}」暂无消息
                        </div>
                        <p className="max-w-[420px] text-xs leading-relaxed text-muted-foreground">
                          可以直接在下方开始该主题的对话，或切换回全部主题查看历史记录。
                        </p>
                      </div>
                      <Button
                        size="xs"
                        variant="outline"
                        className="mt-1 h-7 rounded-lg px-3 text-xs"
                        onClick={() => setActiveTopic("all")}
                      >
                        查看全部主题
                      </Button>
                    </div>
                  ) : (
                    <div className="my-8 flex flex-col gap-4 rounded-2xl bg-surface p-6">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-9">
                          <AvatarFallback className="bg-primary text-sm font-semibold text-primary-foreground">
                            L
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-foreground">
                            欢迎来到「{space.name}」永续空间
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                            {space.description || "无需反复新建会话，所有决策、任务与记忆都会在这里持续沉淀。"}
                          </p>
                        </div>
                      </div>

                      {/* 3-step onboarding readiness checklist */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => openAppSettings("models")}
                          className="flex items-center justify-between gap-2.5 rounded-xl bg-background px-3.5 py-2.5 text-left ring-1 ring-border transition-colors hover:bg-accent/50"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {modelReady ? (
                              <CheckCircle2Icon className="size-4 shrink-0 text-success-foreground" />
                            ) : (
                              <KeyRoundIcon className="size-4 shrink-0 text-warning-foreground" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-foreground">
                                1. 配置对话模型
                              </div>
                              <div className="truncate text-[11px] text-muted-foreground">
                                {modelReady
                                  ? `${leadProvider?.name ?? "模型"} 已就绪`
                                  : "填写 DeepSeek 或兼容网关 API Key"}
                              </div>
                            </div>
                          </div>
                          <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setView("scopes")}
                          className="flex items-center justify-between gap-2.5 rounded-xl bg-background px-3.5 py-2.5 text-left ring-1 ring-border transition-colors hover:bg-accent/50"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {scopeReady ? (
                              <CheckCircle2Icon className="size-4 shrink-0 text-success-foreground" />
                            ) : (
                              <PlugIcon className="size-4 shrink-0 text-muted-foreground" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-foreground">
                                2. 绑定工作区或数据源
                              </div>
                              <div className="truncate text-[11px] text-muted-foreground">
                                {scopeReady
                                  ? `已绑定 ${space.scopes.filter((s) => s.enabled).length} 项数据源`
                                  : "接入本地代码目录、GitHub、Asana 或 WhatsApp"}
                              </div>
                            </div>
                          </div>
                          <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        </button>
                      </div>

                      {/* Starter prompts */}
                      <div className="flex flex-col gap-1.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          试试这样开场
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {starterPrompts.map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              onClick={() => fillComposer(prompt)}
                              className="rounded-lg bg-background px-2.5 py-1.5 text-left text-xs text-muted-foreground ring-1 ring-border transition-colors hover:bg-accent hover:text-foreground"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </MessageScrollerItem>
              ) : null}

              {datedMessages.map((msg) => {
                if (msg.kind === "date") {
                  return (
                    <MessageScrollerItem key={msg.id} messageId={msg.id}>
                      <Marker variant="separator" className="text-[11.5px]">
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
                    <MessageScrollerItem key={msg.id} messageId={msg.id}>
                      <div
                        id={`msg-${msg.id}`}
                        className={cn(
                          "flex flex-col gap-2 rounded-2xl",
                          highlightedElementId === `msg-${msg.id}` &&
                            "lila-arrive-highlight",
                        )}
                      >
                        <MessageHeader className="justify-between gap-2 px-0">
                          <span className="flex items-center gap-2">
                            <Avatar size="sm" className="size-[22px]">
                              <AvatarFallback className="bg-primary text-[11px] font-semibold text-primary-foreground">
                                L
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-[13px] font-semibold text-foreground">
                              {msg.author}
                            </span>
                            <Badge
                              variant="secondary"
                              className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground"
                            >
                              {msg.tag}
                            </Badge>
                          </span>
                          <span className="text-[11.5px] font-normal text-muted-foreground/75 tabular-nums">
                            {msg.time}
                          </span>
                        </MessageHeader>

                        <div className="pl-[30px]">
                          <DigestSection
                            summary={msg.summary}
                            sources={msg.sources}
                            sections={sections}
                            archivedCount={msg.archivedCount}
                            totalCount={msg.totalCount}
                            onAskTopic={fillComposer}
                          />
                        </div>
                      </div>
                    </MessageScrollerItem>
                  );
                }

                if (msg.kind === "user") {
                  const msgTopicObj = space.topics.find((t) => t.id === msg.topic);
                  const lineCount = msg.content.split("\n").length;
                  const isLongUserMsg = lineCount > 12 || msg.content.length > 600;
                  const isExpanded = Boolean(expandedUserMsgs[msg.id]);
                  return (
                    <MessageScrollerItem
                      key={msg.id}
                      messageId={msg.id}
                      scrollAnchor
                    >
                      <Message align="end" id={`msg-${msg.id}`} className="group/msg">
                        <MessageContent className="gap-1">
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
                          <MessageFooter className="flex items-center justify-end gap-1.5 px-0.5 text-[11px] font-normal text-muted-foreground/75 tabular-nums">
                            <span className="inline-flex items-center gap-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                className="size-5 rounded-md text-muted-foreground hover:text-foreground"
                                aria-label="复制消息"
                                onClick={() => copyMessageText(msg.id, msg.content)}
                              >
                                {copiedMsgId === msg.id ? (
                                  <CheckIcon className="size-3 text-success-foreground" />
                                ) : (
                                  <CopyIcon className="size-3" />
                                )}
                              </Button>
                              {space.topics.length > 1 && (
                                <DropdownMenu>
                                  <DropdownMenuTrigger
                                    render={
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-xs"
                                        className="size-5 rounded-md text-muted-foreground hover:text-foreground"
                                        aria-label="修改归属主题"
                                      />
                                    }
                                  >
                                    <TagIcon className="size-3" />
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    {space.topics.map((t) => (
                                      <DropdownMenuItem
                                        key={t.id}
                                        className="gap-2 text-xs"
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
                            </span>
                            {msgTopicObj && msgTopicObj.id !== "all" && (
                              <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
                                <StatusDot tone={msgTopicObj.dot} />
                                {msgTopicObj.name}
                              </span>
                            )}
                            <span>{msg.time}</span>
                          </MessageFooter>
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  );
                }

                if (msg.kind === "lead") {
                  const rawContent = msg.content ?? msg.paragraphs.join("\n\n");
                  const displayContent = resolveContactIdsInText(
                    rawContent,
                    contactNames,
                  );
                  const hasContent = displayContent.trim().length > 0;
                  return (
                    <MessageScrollerItem key={msg.id} messageId={msg.id}>
                      <div id={`msg-${msg.id}`} className="group/msg flex flex-col gap-2">
                        <MessageHeader className="justify-between gap-2 px-0">
                          <span className="flex items-center gap-2">
                            <Avatar size="sm" className="size-[22px]">
                              <AvatarFallback className="bg-primary text-[11px] font-semibold text-primary-foreground">
                                L
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-[13px] font-semibold text-foreground">
                              {msg.author}
                            </span>
                            <Badge
                              variant="secondary"
                              className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground"
                            >
                              {msg.tag}
                            </Badge>
                          </span>
                          <span className="flex items-center gap-1.5">
                            {!msg.streaming && !msg.error && hasContent && (
                              <span className="inline-flex items-center gap-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  className="size-6 rounded-md text-muted-foreground hover:text-foreground"
                                  aria-label="复制回复"
                                  title="复制回复"
                                  onClick={() => copyMessageText(msg.id, displayContent)}
                                >
                                  {copiedMsgId === msg.id ? (
                                    <CheckIcon className="size-3 text-success-foreground" />
                                  ) : (
                                    <CopyIcon className="size-3" />
                                  )}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  className="size-6 rounded-md text-muted-foreground hover:text-foreground"
                                  aria-label="引用追问"
                                  title="引用追问"
                                  onClick={() => quoteMessage(displayContent)}
                                >
                                  <QuoteIcon className="size-3" />
                                </Button>
                                {space.topics.length > 1 && (
                                  <DropdownMenu>
                                    <DropdownMenuTrigger
                                      render={
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon-xs"
                                          className="size-6 rounded-md text-muted-foreground hover:text-foreground"
                                          aria-label="修改归属主题"
                                          title="修改归属主题"
                                        />
                                      }
                                    >
                                      <TagIcon className="size-3" />
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                      {space.topics.map((t) => (
                                        <DropdownMenuItem
                                          key={t.id}
                                          className="gap-2 text-xs"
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
                              </span>
                            )}
                            <span className="text-[11.5px] font-normal text-muted-foreground/75 tabular-nums">
                              {msg.time}
                            </span>
                          </span>
                        </MessageHeader>

                        <div className="flex min-w-0 flex-col gap-2 pl-[30px]">
                          {msg.error ? (
                            <div className="flex flex-col gap-2.5 rounded-xl bg-destructive/10 px-3.5 py-3 text-sm text-destructive-foreground">
                              <div className="flex items-start gap-2">
                                <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                                <p className="select-text whitespace-pre-wrap leading-relaxed">
                                  {msg.error}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {msg.errorCode === "MISSING_API_KEY" && (
                                  <Button
                                    size="xs"
                                    variant="secondary"
                                    className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                                    onClick={() => openAppSettings("models")}
                                  >
                                    <KeyRoundIcon className="size-3.5" />
                                    <span>前往配置模型 API Key</span>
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
                                <span className="inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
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
                                  <TraceLine className="w-full justify-between text-[13px]">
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
                        </div>
                      </div>
                    </MessageScrollerItem>
                  );
                }

                if (msg.kind === "approval") {
                  const pendingItem = space.pendingItems.find(
                    (p) => p.id === msg.pendingId,
                  );
                  if (!pendingItem) return null;
                  return (
                    <MessageScrollerItem key={msg.id} messageId={msg.id}>
                      <div className="pl-[30px]">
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
                          onOpenDiff={() => openTaskSheet(pendingItem.taskId)}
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

      {/* Bottom Prompt Input */}
      <PromptComposer />
    </div>
  );
}
