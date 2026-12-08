import { useMemo, useState } from "react";
import {
  AlertCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  KeyRoundIcon,
  SparklesIcon,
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
import { Marker, MarkerContent } from "@/components/ui/marker";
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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function ChatView() {
  const space = useActiveSpace();
  const activeTopic = useWorkspaceStore((s) => s.activeTopic);
  const setActiveTopic = useWorkspaceStore((s) => s.setActiveTopic);
  const openTaskSheet = useWorkspaceStore((s) => s.openTaskSheet);
  const fillComposer = useWorkspaceStore((s) => s.fillComposer);
  const openMemoriesView = useWorkspaceStore((s) => s.openMemoriesView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const modelSettings = useWorkspaceStore((s) => s.modelSettings);
  const connectorAccounts = useWorkspaceStore((s) => s.connectorAccounts);
  const updatePendingDraft = useWorkspaceStore((s) => s.updatePendingDraft);

  const contactNames = useMemo(
    () => extractWhatsAppContactNames(connectorAccounts),
    [connectorAccounts],
  );
  const updatePendingPrTitle = useWorkspaceStore((s) => s.updatePendingPrTitle);
  const resolvePending = useWorkspaceStore((s) => s.resolvePending);

  const [topicOpen, setTopicOpen] = useState(false);

  const hasAnyModelKey =
    modelSettings?.providers.some((p) => p.hasSecret) ?? false;

  const topicObj =
    space.topics.find((t) => t.id === activeTopic) ?? space.topics[0]!;
  const isFiltered = activeTopic !== "all";

  const visibleMessages = space.messages.filter((m) => {
    if (activeTopic === "all" || m.kind === "digest") return true;
    return m.topic === activeTopic;
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Main Pane Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <span className="text-[13.5px] font-semibold tracking-tight text-foreground">
          {space.name}
        </span>

        <Popover open={topicOpen} onOpenChange={setTopicOpen}>
          <PopoverTrigger
            render={
              <button
                type="button"
                title="按主题筛选当前对话与右侧待办"
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
                  isFiltered
                    ? "bg-info/10 text-info-foreground"
                    : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
                )}
              />
            }
          >
            {isFiltered ? (
              <>
                <StatusDot tone={topicObj.dot} />
                <span>{topicObj.name}</span>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label="清除主题筛选"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveTopic("all");
                    setTopicOpen(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.stopPropagation();
                      setActiveTopic("all");
                      setTopicOpen(false);
                    }
                  }}
                  className="ml-0.5 inline-flex size-4 items-center justify-center rounded-sm hover:bg-info/15"
                >
                  <XIcon className="size-3" />
                </span>
              </>
            ) : (
              <>
                <span>全部主题</span>
                <ChevronDownIcon className="size-3.5" />
              </>
            )}
          </PopoverTrigger>

          <PopoverContent
            align="end"
            sideOffset={6}
            className="w-[200px] gap-0.5 rounded-xl p-1.5"
          >
            <div className="px-2 pt-1 pb-1.5 text-[11px] font-semibold text-muted-foreground/75">
              按主题筛选视图
            </div>
            {space.topics.map((t) => {
              const selected = activeTopic === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTopic(t.id);
                    setTopicOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-[7px] text-left text-[13px] transition-colors",
                    selected
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <StatusDot tone={t.dot} />
                    <span className="truncate">{t.name}</span>
                  </span>
                  {selected && <CheckIcon className="size-3.5 shrink-0" />}
                </button>
              );
            })}
          </PopoverContent>
        </Popover>
      </div>

      {/* Conversation Thread powered by shadcn MessageScroller */}
      <MessageScrollerProvider autoScroll>
        <MessageScroller className="flex-1">
          <MessageScrollerViewport className="px-6 py-5">
            <MessageScrollerContent className="mx-auto max-w-[700px] gap-[22px]">
              {visibleMessages.length === 0 ? (
                <MessageScrollerItem messageId="empty-space">
                  <div className="my-12 flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-8 text-center">
                    <Avatar className="size-9">
                      <AvatarFallback className="bg-primary text-sm font-semibold text-primary-foreground">
                        L
                      </AvatarFallback>
                    </Avatar>
                    <div className="space-y-1">
                      <div className="text-sm font-semibold text-foreground">
                        「{space.name}」永续空间已就绪
                      </div>
                      <p className="max-w-[420px] text-xs leading-relaxed text-muted-foreground">
                        {space.description ||
                          "直接发消息与总管 Lila 对话；关闭窗口后本地 Core 仍保持运行，重新打开秒恢复。"}
                      </p>
                    </div>
                    {coreStatus === "connected" && !hasAnyModelKey && (
                      <Button
                        size="sm"
                        className="mt-1 gap-1.5 rounded-lg"
                        onClick={() => openAppSettings("models")}
                      >
                        <KeyRoundIcon className="size-3.5" />
                        <span>配置 DeepSeek / 模型 API Key</span>
                      </Button>
                    )}
                  </div>
                </MessageScrollerItem>
              ) : (
                <MessageScrollerItem messageId="marker-today">
                  <Marker variant="separator" className="text-[11.5px]">
                    <MarkerContent>今天</MarkerContent>
                  </Marker>
                </MessageScrollerItem>
              )}

              {visibleMessages.map((msg) => {
                if (msg.kind === "digest") {
                  const sections =
                    activeTopic === "all"
                      ? msg.sections
                      : msg.sections.filter((sec) => sec.topic === activeTopic);
                  if (sections.length === 0) return null;

                  return (
                    <MessageScrollerItem key={msg.id} messageId={msg.id}>
                      <div id={`msg-${msg.id}`} className="flex flex-col gap-2">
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
                            sources={msg.sources}
                            sections={sections}
                            archivedCount={msg.archivedCount}
                            onAskTopic={fillComposer}
                          />
                        </div>
                      </div>
                    </MessageScrollerItem>
                  );
                }

                if (msg.kind === "user") {
                  return (
                    <MessageScrollerItem
                      key={msg.id}
                      messageId={msg.id}
                      scrollAnchor
                    >
                      <Message align="end" id={`msg-${msg.id}`}>
                        <MessageContent className="gap-1">
                          <Bubble
                            variant="tinted"
                            align="end"
                            className="max-w-[72%]"
                          >
                            <BubbleContent className="select-text rounded-[14px_14px_4px_14px] px-3.5 py-2.5 text-sm leading-[1.65]">
                              {msg.content}
                            </BubbleContent>
                          </Bubble>
                          <MessageFooter className="px-0.5 text-[11px] font-normal text-muted-foreground/75 tabular-nums">
                            {msg.time}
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
                      <div id={`msg-${msg.id}`} className="flex flex-col gap-2">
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

                        <div className="flex min-w-0 flex-col gap-2 pl-[30px]">
                          {msg.error ? (
                            <div className="flex flex-col gap-2.5 rounded-xl bg-destructive/10 px-3.5 py-3 text-sm text-destructive-foreground">
                              <div className="flex items-start gap-2">
                                <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                                <p className="select-text whitespace-pre-wrap leading-relaxed">
                                  {msg.error}
                                </p>
                              </div>
                              {msg.errorCode === "MISSING_API_KEY" && (
                                <div>
                                  <Button
                                    size="xs"
                                    variant="secondary"
                                    className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                                    onClick={() => openAppSettings("models")}
                                  >
                                    <KeyRoundIcon className="size-3.5" />
                                    <span>前往配置模型 API Key</span>
                                  </Button>
                                </div>
                              )}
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
                          onDraftChange={(val) =>
                            updatePendingDraft(pendingItem.id, val)
                          }
                          onPrTitleChange={(val) =>
                            updatePendingPrTitle(pendingItem.id, val)
                          }
                          onOpenDiff={() => openTaskSheet(pendingItem.taskId)}
                          onResolve={(decision) =>
                            resolvePending(pendingItem.id, decision)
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
