import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpIcon,
  AtSignIcon,
  ClockIcon,
  FolderInputIcon,
  KeyRoundIcon,
  PencilIcon,
  PlugIcon,
  RotateCcwIcon,
  SearchIcon,
  SquareIcon,
  TagIcon,
  XIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { selectLeadProvider, useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function PromptComposer() {
  const space = useActiveSpace();
  const activeTopic = useWorkspaceStore((s) => s.activeTopic);
  const setActiveTopic = useWorkspaceStore((s) => s.setActiveTopic);
  const composerText = useWorkspaceStore((s) => s.draftsBySpace[s.activeSpaceId] ?? "");
  const queuedMessage = useWorkspaceStore((s) => s.queuedMessageBySpace[s.activeSpaceId] ?? "");
  const sending = useWorkspaceStore((s) => s.sendingBySpace[s.activeSpaceId] ?? false);
  const composerFocusNonce = useWorkspaceStore((s) => s.composerFocusNonce);
  const setComposerText = useWorkspaceStore((s) => s.setComposerText);
  const fillComposer = useWorkspaceStore((s) => s.fillComposer);
  const mentionMember = useWorkspaceStore((s) => s.mentionMember);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setView = useWorkspaceStore((s) => s.setView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const hasSettings = useWorkspaceStore((s) => s.modelSettings !== null);
  const leadProvider = useWorkspaceStore(selectLeadProvider);
  const sendMessage = useWorkspaceStore((s) => s.sendMessage);
  const abortStreaming = useWorkspaceStore((s) => s.abortStreaming);
  const queueMessage = useWorkspaceStore((s) => s.queueMessage);
  const clearQueuedMessage = useWorkspaceStore((s) => s.clearQueuedMessage);
  const popQueuedMessageToDraft = useWorkspaceStore((s) => s.popQueuedMessageToDraft);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStart, setMentionStart] = useState<number>(-1);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const hasDraft = composerText.trim().length > 0;
  const needsModel = hasSettings && !leadProvider?.hasSecret;
  const hasExternalScope = space.scopes.some((scope) => scope.enabled && scope.icon !== "folder");
  const isStreaming = space.messages.some((m) => m.kind === "lead" && m.streaming);
  const workerBots = space.bots.filter((b) => !(b.isLead ?? b.id.startsWith("lead")));
  const activeTopicObj = space.topics.find((t) => t.id === activeTopic) ?? space.topics[0]!;

  const lastUserMessage = useMemo(() => {
    for (let i = space.messages.length - 1; i >= 0; i--) {
      const m = space.messages[i];
      if (m?.kind === "user") return m.content;
    }
    return null;
  }, [space.messages]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return space.bots.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        (b.roleKey ?? "").toLowerCase().includes(q),
    );
  }, [mentionQuery, space.bots]);

  const mentionOpen = mentionQuery !== null && mentionCandidates.length > 0;

  useEffect(() => {
    if (composerFocusNonce > 0) {
      textareaRef.current?.focus();
    }
  }, [composerFocusNonce]);

  const detectMention = (value: string, cursor: number) => {
    const before = value.slice(0, cursor);
    const match = /(?:^|\s)@([^\s@]*)$/.exec(before);
    if (match) {
      const atPos = before.lastIndexOf("@");
      setMentionStart(atPos);
      setMentionQuery(match[1] ?? "");
      setMentionIndex(0);
    } else {
      setMentionStart(-1);
      setMentionQuery(null);
    }
  };

  const applyMention = (name: string) => {
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? composerText.length;
    if (mentionStart >= 0) {
      const next = `${composerText.slice(0, mentionStart)}@${name} ${composerText.slice(cursor)}`;
      setComposerText(next);
      setMentionQuery(null);
      setMentionStart(-1);
      window.requestAnimationFrame(() => {
        if (!el) return;
        const pos = mentionStart + name.length + 2;
        el.focus();
        el.setSelectionRange(pos, pos);
      });
    } else {
      mentionMember(name);
      setMentionQuery(null);
    }
  };

  const handleSubmit = () => {
    if (!hasDraft || needsModel) return;
    if (isStreaming) {
      queueMessage(composerText);
      return;
    }
    sendMessage();
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files = Array.from(e.dataTransfer.files);
    const paths = files
      .map((f) => (f as File & { path?: string }).path || f.name)
      .filter(Boolean);
    if (paths.length === 0) return;
    const inserted = paths.join("\n");
    const next = composerText.trim()
      ? `${composerText.trimEnd()}\n${inserted}`
      : inserted;
    setComposerText(next);
    textareaRef.current?.focus();
  };

  return (
    <div
      className="shrink-0 px-6 pt-2.5 pb-4"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setIsDraggingFile(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDraggingFile(false);
        }
      }}
      onDrop={handleDrop}
    >
      <div className="relative mx-auto max-w-[700px]">
        {/* Queued next message bar when user submits while assistant is streaming */}
        {queuedMessage && (
          <div className="mb-1.5 flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-1.5 text-xs ring-1 ring-border">
            <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <ClockIcon className="size-3.5 shrink-0 text-info-foreground" />
              <span className="shrink-0 font-medium text-foreground">
                回复完成后将自动发送：
              </span>
              <span className="truncate">{queuedMessage}</span>
            </span>
            <span className="flex shrink-0 items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-5 rounded-md text-muted-foreground hover:text-foreground"
                aria-label="编辑待发消息"
                title="拉回输入框编辑"
                onClick={popQueuedMessageToDraft}
              >
                <PencilIcon className="size-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-5 rounded-md text-muted-foreground hover:text-destructive-foreground"
                aria-label="取消待发消息"
                title="取消排队"
                onClick={clearQueuedMessage}
              >
                <XIcon className="size-3" />
              </Button>
            </span>
          </div>
        )}

        {/* @Mention autocomplete popover */}
        {mentionOpen && (
          <div
            role="listbox"
            aria-label="选择要 @ 的团队成员"
            className="absolute right-0 bottom-full left-0 z-30 mb-1.5 max-w-[300px] overflow-hidden rounded-xl bg-popover p-1 shadow-lg ring-1 ring-foreground/10"
          >
            <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
              选择成员（↑↓ 选择，Enter 确认）
            </div>
            {mentionCandidates.map((bot, idx) => {
              const selected = idx === mentionIndex;
              const isLead = bot.isLead ?? bot.id.startsWith("lead");
              return (
                <button
                  key={bot.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyMention(bot.name);
                  }}
                  onMouseEnter={() => setMentionIndex(idx)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                    selected
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground hover:bg-muted/60",
                  )}
                >
                  <Avatar size="sm" className="size-5">
                    <AvatarFallback
                      className={cn(
                        "text-[10px] font-semibold",
                        isLead
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-foreground",
                      )}
                    >
                      {bot.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <span className="font-medium">{bot.name}</span>
                  <span className="ml-auto truncate text-[11px] text-muted-foreground">
                    {bot.role}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <InputGroup
          className={cn(
            "lila-composer-ring relative h-auto flex-col items-stretch rounded-2xl border-0 bg-card has-[[data-slot=input-group-control]:focus-visible]:ring-0",
            isDraggingFile && "ring-2 ring-info/60",
          )}
        >
          {isDraggingFile && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 rounded-2xl bg-card/90 text-xs font-medium text-info-foreground">
              <FolderInputIcon className="size-4" />
              <span>松手将文件或目录路径插入输入框</span>
            </div>
          )}

          <InputGroupTextarea
            ref={textareaRef}
            rows={1}
            value={composerText}
            onChange={(e) => {
              const val = e.target.value;
              setComposerText(val);
              detectMention(val, e.target.selectionStart ?? val.length);
            }}
            onClick={(e) => {
              const target = e.currentTarget;
              detectMention(target.value, target.selectionStart ?? target.value.length);
            }}
            onBlur={() => {
              window.setTimeout(() => {
                setMentionQuery(null);
              }, 120);
            }}
            onKeyDown={(e) => {
              if (mentionOpen) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setMentionIndex((i) => (i + 1) % mentionCandidates.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setMentionIndex(
                    (i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length,
                  );
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  const chosen = mentionCandidates[mentionIndex];
                  if (chosen) applyMention(chosen.name);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setMentionQuery(null);
                  return;
                }
              }
              // Recall last sent user message with ArrowUp when input is empty
              if (
                e.key === "ArrowUp" &&
                !composerText &&
                lastUserMessage &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                setComposerText(lastUserMessage);
                return;
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            aria-label="消息"
            aria-describedby={needsModel ? "composer-model-status" : undefined}
            aria-keyshortcuts="Enter"
            placeholder={
              isStreaming
                ? "Lila 正在回复中，输入下一句按 Enter 自动排队，或按 Esc 停止…"
                : activeTopic !== "all"
                  ? `在「${activeTopicObj.name}」主题下与 Lila 对话，或输入 @ 交代成员…`
                  : "和 Lila 对话，或输入 @ 交代专业成员…"
            }
            className="min-h-[44px] max-h-[144px] px-3.5 pt-3 pb-1.5 text-sm leading-relaxed placeholder:text-muted-foreground/75"
          />

          <InputGroupAddon
            align="block-end"
            className="w-full cursor-default justify-between gap-2 px-2.5 pt-1 pb-2"
          >
            {needsModel ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => openAppSettings("models")}
                >
                  <KeyRoundIcon data-icon="inline-start" />
                  配置对话模型
                </Button>
                <span id="composer-model-status" className="text-xs text-muted-foreground">
                  {leadProvider ? `${leadProvider.name} 需要 API Key` : "请选择对话使用的服务商"}
                </span>
              </div>
            ) : (
              <div className="flex min-w-0 flex-wrap items-center gap-0.5">
                {/* Explicit topic destination pill (only shown when space has multiple topics) */}
                {(space.topics.length > 2 || activeTopic !== "all") && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className={cn(
                            "gap-1 font-normal",
                            activeTopic !== "all"
                              ? "bg-info/10 text-info-foreground hover:bg-info/15 hover:text-info-foreground"
                              : "text-muted-foreground",
                          )}
                        />
                      }
                    >
                      {activeTopic !== "all" ? (
                        <StatusDot tone={activeTopicObj.dot} />
                      ) : (
                        <TagIcon className="size-3" />
                      )}
                      <span className="max-w-[96px] truncate">
                        {activeTopic !== "all" ? activeTopicObj.name : "归类主题"}
                      </span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" side="top">
                      {space.topics.map((t) => (
                        <DropdownMenuItem
                          key={t.id}
                          onClick={() => setActiveTopic(t.id)}
                          className="gap-2 text-xs"
                        >
                          {t.id !== "all" ? (
                            <StatusDot tone={t.dot} />
                          ) : (
                            <TagIcon className="size-3 text-muted-foreground" />
                          )}
                          <span>{t.id === "all" ? "不指定主题（通用）" : t.name}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                {/* @Member picker */}
                {workerBots.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="font-normal text-muted-foreground"
                        />
                      }
                    >
                      <AtSignIcon data-icon="inline-start" />
                      成员
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" side="top">
                      {workerBots.map((bot) => (
                        <DropdownMenuItem
                          key={bot.id}
                          onClick={() => mentionMember(bot.name)}
                          className="gap-2 text-xs"
                        >
                          <span className="font-medium">@{bot.name}</span>
                          <span className="text-muted-foreground">{bot.role}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                {!hasDraft && (
                  <>
                    {hasExternalScope ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="font-normal text-muted-foreground"
                        onClick={() => fillComposer("帮我汇总当前空间最近的外部动态")}
                      >
                        <RotateCcwIcon data-icon="inline-start" />
                        汇总近期动态
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="font-normal text-muted-foreground"
                        onClick={() => setView("scopes")}
                      >
                        <PlugIcon data-icon="inline-start" />
                        管理数据源
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="font-normal text-muted-foreground"
                      onClick={() => setActiveDialog("cmd")}
                    >
                      <SearchIcon data-icon="inline-start" />
                      搜索空间
                    </Button>
                  </>
                )}
              </div>
            )}

            <div className="flex shrink-0 items-center gap-1.5">
              {isStreaming && hasDraft && !needsModel && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-7 gap-1 rounded-lg px-2 text-xs"
                  onClick={handleSubmit}
                  title="当前回复完成后自动发出"
                >
                  <ClockIcon className="size-3" />
                  <span>排队</span>
                </Button>
              )}
              {isStreaming ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  className="h-7 gap-1.5 rounded-lg px-2.5 text-xs"
                  onClick={abortStreaming}
                  aria-label="停止生成"
                >
                  <SquareIcon className="size-3 fill-current" />
                  <span>停止</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  size="icon-sm"
                  className="size-7 shrink-0 rounded-lg"
                  onClick={handleSubmit}
                  disabled={!hasDraft || sending || needsModel}
                  aria-label={sending ? "正在发送消息" : "发送消息"}
                >
                  {sending ? <Spinner /> : <ArrowUpIcon />}
                </Button>
              )}
            </div>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </div>
  );
}
