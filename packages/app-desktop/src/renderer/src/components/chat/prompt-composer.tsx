import {
  AlertCircleIcon,
  ArrowUpIcon,
  AtSignIcon,
  BookOpenIcon,
  ClockIcon,
  FolderInputIcon,
  KeyRoundIcon,
  PencilIcon,
  PlugIcon,
  QuoteIcon,
  RotateCcwIcon,
  SearchIcon,
  SlashIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { SHORTCUTS } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import {
  type QueuedMessageItem,
  selectLeadProvider,
  useActiveSpace,
  useWorkspaceStore,
} from "@/store/workspace-store";

const EMPTY_QUEUE: QueuedMessageItem[] = [];

function stripSlashTrigger(text: string): string {
  return /^\/[^\s/]*$/.test(text.trim()) ? "" : text;
}

interface SlashCommandItem {
  id: string;
  cmd: string;
  label: string;
  desc: string;
  icon: typeof RotateCcwIcon;
  run: () => void;
}

export function PromptComposer() {
  const space = useActiveSpace();
  const activeTopic = useWorkspaceStore((s) => s.activeTopic);
  const setActiveTopic = useWorkspaceStore((s) => s.setActiveTopic);
  const composerText = useWorkspaceStore((s) => s.draftsBySpace[s.activeSpaceId] ?? "");
  const composerQuote = useWorkspaceStore((s) => s.quoteBySpace[s.activeSpaceId] ?? null);
  const queuedMessages = useWorkspaceStore(
    (s) => s.queuedMessagesBySpace[s.activeSpaceId] ?? EMPTY_QUEUE,
  );
  const sending = useWorkspaceStore((s) => s.sendingBySpace[s.activeSpaceId] ?? false);
  const composerFocusNonce = useWorkspaceStore((s) => s.composerFocusNonce);
  const setComposerText = useWorkspaceStore((s) => s.setComposerText);
  const clearComposerQuote = useWorkspaceStore((s) => s.clearComposerQuote);
  const mentionMember = useWorkspaceStore((s) => s.mentionMember);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setView = useWorkspaceStore((s) => s.setView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const openSourceMessage = useWorkspaceStore((s) => s.openSourceMessage);
  const hasSettings = useWorkspaceStore((s) => s.modelSettings !== null);
  const leadProvider = useWorkspaceStore(selectLeadProvider);
  const sendMessage = useWorkspaceStore((s) => s.sendMessage);
  const abortStreaming = useWorkspaceStore((s) => s.abortStreaming);
  const queueMessage = useWorkspaceStore((s) => s.queueMessage);
  const removeQueuedMessage = useWorkspaceStore((s) => s.removeQueuedMessage);
  const popQueuedMessageToDraft = useWorkspaceStore((s) => s.popQueuedMessageToDraft);
  const retryQueuedMessage = useWorkspaceStore((s) => s.retryQueuedMessage);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStart, setMentionStart] = useState<number>(-1);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const hasDraft = composerText.trim().length > 0;
  const canSend = hasDraft || composerQuote !== null;
  const needsModel = hasSettings && !leadProvider?.hasSecret;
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

  const slashCommands = useMemo<SlashCommandItem[]>(() => {
    const base: SlashCommandItem[] = [
      {
        id: "digest",
        cmd: "/简报",
        label: "汇总近期动态",
        desc: "让 Lila 梳理当前空间最近未读的外部消息",
        icon: RotateCcwIcon,
        run: () => {
          const existing = stripSlashTrigger(
            useWorkspaceStore.getState().draftsBySpace[
              useWorkspaceStore.getState().activeSpaceId
            ] ?? "",
          ).trim();
          const prompt = existing
            ? `帮我汇总当前空间最近的外部动态，重点关注：${existing}`
            : "帮我汇总当前空间最近的外部动态";
          setComposerText(prompt);
        },
      },
      {
        id: "remember",
        cmd: "/记住",
        label: "记住一条信息",
        desc: "告诉 Lila 长期牢记的偏好、规则或联系人",
        icon: BookOpenIcon,
        run: () => {
          const existing = stripSlashTrigger(
            useWorkspaceStore.getState().draftsBySpace[
              useWorkspaceStore.getState().activeSpaceId
            ] ?? "",
          );
          const trimmed = existing.trim();
          const next = trimmed
            ? trimmed.startsWith("请帮我记住：")
              ? trimmed
              : `请帮我记住：${trimmed}`
            : "请帮我记住：";
          setComposerText(next);
        },
      },
      {
        id: "search",
        cmd: "/搜索",
        label: "搜索空间记录",
        desc: `查找历史消息、记忆、外部动态或切换空间（${SHORTCUTS.search()}）`,
        icon: SearchIcon,
        run: () => {
          const current =
            useWorkspaceStore.getState().draftsBySpace[
              useWorkspaceStore.getState().activeSpaceId
            ] ?? "";
          if (/^\/[^\s/]*$/.test(current.trim())) {
            setComposerText("");
          }
          setActiveDialog("cmd");
        },
      },
      {
        id: "connections",
        cmd: "/连接",
        label: "管理外部连接",
        desc: "接入 GitHub、Asana、邮箱、WhatsApp 或本地目录",
        icon: PlugIcon,
        run: () => {
          const current =
            useWorkspaceStore.getState().draftsBySpace[
              useWorkspaceStore.getState().activeSpaceId
            ] ?? "";
          if (/^\/[^\s/]*$/.test(current.trim())) {
            setComposerText("");
          }
          setView("scopes");
        },
      },
    ];
    for (const bot of workerBots) {
      base.push({
        id: `bot-${bot.id}`,
        cmd: `/交给${bot.name}`,
        label: `交给 ${bot.name}`,
        desc: bot.role || "异步派单给专业成员",
        icon: AtSignIcon,
        run: () => {
          const existing = stripSlashTrigger(
            useWorkspaceStore.getState().draftsBySpace[
              useWorkspaceStore.getState().activeSpaceId
            ] ?? "",
          );
          const next = existing.trim()
            ? `@${bot.name} ${existing.replace(/^@\S+\s*/, "")}`
            : `@${bot.name} `;
          setComposerText(next);
          textareaRef.current?.focus();
        },
      });
    }
    return base;
  }, [setActiveDialog, setComposerText, setView, workerBots]);

  const slashCandidates = useMemo(() => {
    if (slashQuery === null) return [];
    const q = slashQuery.toLowerCase();
    if (!q) return slashCommands;
    return slashCommands.filter(
      (item) =>
        item.cmd.toLowerCase().includes(q) ||
        item.label.toLowerCase().includes(q) ||
        item.desc.toLowerCase().includes(q),
    );
  }, [slashCommands, slashQuery]);

  const mentionOpen = mentionQuery !== null && mentionCandidates.length > 0;
  const slashOpen = !mentionOpen && slashQuery !== null && slashCandidates.length > 0;

  useEffect(() => {
    if (composerFocusNonce > 0) {
      textareaRef.current?.focus();
    }
  }, [composerFocusNonce]);

  const detectTriggers = (value: string, cursor: number) => {
    const before = value.slice(0, cursor);
    const mentionMatch = /(?:^|\s)@([^\s@]*)$/.exec(before);
    if (mentionMatch) {
      const atPos = before.lastIndexOf("@");
      setMentionStart(atPos);
      setMentionQuery(mentionMatch[1] ?? "");
      setMentionIndex(0);
      setSlashQuery(null);
      return;
    }
    setMentionStart(-1);
    setMentionQuery(null);

    const slashMatch = /^\/([^\s/]*)$/.exec(before);
    if (slashMatch) {
      setSlashQuery(slashMatch[1] ?? "");
      setSlashIndex(0);
    } else {
      setSlashQuery(null);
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

  const applySlashCommand = (item: SlashCommandItem) => {
    setSlashQuery(null);
    item.run();
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleSubmit = () => {
    if (!canSend || needsModel) return;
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
        {/* Queued messages list when user submits while assistant is streaming */}
        {queuedMessages.length > 0 && (
          <div className="mb-1.5 flex flex-col gap-1">
            {queuedMessages.map((qItem, idx) => (
              <div
                key={qItem.id}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-1.5 text-xs ring-1",
                  qItem.error ? "ring-destructive/40" : "ring-border",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  {qItem.sending ? (
                    <Spinner className="size-3.5 shrink-0 text-info-foreground" />
                  ) : qItem.error ? (
                    <AlertCircleIcon className="size-3.5 shrink-0 text-destructive-foreground" />
                  ) : (
                    <ClockIcon className="size-3.5 shrink-0 text-info-foreground" />
                  )}
                  <span className="shrink-0 font-medium text-foreground">
                    {qItem.sending
                      ? "发送中："
                      : qItem.error
                        ? "发送失败："
                        : queuedMessages.length > 1
                          ? `待发 #${idx + 1}：`
                          : "待发送："}
                  </span>
                  {qItem.topicName && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      {qItem.topicName}
                    </span>
                  )}
                  <span className="truncate">
                    {qItem.text || (qItem.quote ? `引用：${qItem.quote.snippet}` : "")}
                  </span>
                  {qItem.error && (
                    <span className="shrink-0 text-destructive-foreground">
                      （{qItem.error}）
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {qItem.error && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-6 rounded-md px-2 text-xs text-info-foreground hover:text-info-foreground"
                      onClick={() => retryQueuedMessage(qItem.id)}
                    >
                      重试
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={qItem.sending}
                    className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                    aria-label="编辑待发消息"
                    title="拉回输入框编辑"
                    onClick={() => popQueuedMessageToDraft(qItem.id)}
                  >
                    <PencilIcon className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={qItem.sending}
                    className="size-7 rounded-md text-muted-foreground hover:text-destructive-foreground"
                    aria-label="取消待发消息"
                    title="移除该条待发消息"
                    onClick={() => removeQueuedMessage(qItem.id)}
                  >
                    <XIcon className="size-3.5" />
                  </Button>
                </span>
              </div>
            ))}
          </div>
        )}

        {/* @Mention autocomplete popover */}
        {mentionOpen && (
          <div
            role="listbox"
            aria-label="选择要 @ 的团队成员"
            className="absolute right-0 bottom-full left-0 z-30 mb-1.5 max-w-[320px] overflow-hidden rounded-xl bg-popover p-1 shadow-lg ring-1 ring-foreground/10"
          >
            <div className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
              选择成员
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
                    "flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
                    selected
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground hover:bg-muted/60",
                  )}
                >
                  <Avatar size="sm" className="size-5">
                    <AvatarFallback
                      className={cn(
                        "text-xs font-semibold",
                        isLead
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-foreground",
                      )}
                    >
                      {bot.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <span className="font-medium">{bot.name}</span>
                  <span className="ml-auto truncate text-xs text-muted-foreground">
                    {bot.role}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* /Slash command autocomplete popover */}
        {slashOpen && (
          <div
            role="listbox"
            aria-label="快捷指令"
            className="absolute right-0 bottom-full left-0 z-30 mb-1.5 max-w-[360px] overflow-hidden rounded-xl bg-popover p-1 shadow-lg ring-1 ring-foreground/10"
          >
            <div className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
              快捷指令
            </div>
            {slashCandidates.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === slashIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applySlashCommand(item);
                  }}
                  onMouseEnter={() => setSlashIndex(idx)}
                  className={cn(
                    "flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors",
                    selected
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground hover:bg-muted/60",
                  )}
                >
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="shrink-0 text-sm font-medium">{item.cmd}</span>
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    {item.desc}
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

          {/* Removable quote chip (never overwrites user draft; keeps fullText for sending) */}
          {composerQuote && (
            <div className="mx-3 mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-xs ring-1 ring-border">
              {composerQuote.sourceId && composerQuote.sourceKind === "message" ? (
                <button
                  type="button"
                  onClick={() => void openSourceMessage(composerQuote.sourceId!)}
                  title="点击查看引用原文"
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-muted-foreground transition-colors hover:text-foreground"
                >
                  <QuoteIcon className="size-3.5 shrink-0 text-info-foreground" />
                  <span className="shrink-0 font-medium text-foreground">
                    {composerQuote.label}：
                  </span>
                  <span className="truncate">{composerQuote.snippet}</span>
                </button>
              ) : (
                <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  <QuoteIcon className="size-3.5 shrink-0 text-info-foreground" />
                  <span className="shrink-0 font-medium text-foreground">
                    {composerQuote.label}：
                  </span>
                  <span className="truncate">{composerQuote.snippet}</span>
                </span>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-6 shrink-0 rounded-md text-muted-foreground hover:text-foreground"
                aria-label="移除引用"
                onClick={clearComposerQuote}
              >
                <XIcon className="size-3.5" />
              </Button>
            </div>
          )}

          <InputGroupTextarea
            ref={textareaRef}
            rows={1}
            value={composerText}
            onChange={(e) => {
              const val = e.target.value;
              setComposerText(val);
              detectTriggers(val, e.target.selectionStart ?? val.length);
            }}
            onClick={(e) => {
              const target = e.currentTarget;
              detectTriggers(target.value, target.selectionStart ?? target.value.length);
            }}
            onBlur={() => {
              window.setTimeout(() => {
                setMentionQuery(null);
                setSlashQuery(null);
              }, 120);
            }}
            onKeyDown={(e) => {
              // Always let IME composition finish first (Chinese/Japanese/Korean input methods)
              if (e.nativeEvent.isComposing || e.keyCode === 229) {
                return;
              }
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
              if (slashOpen) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSlashIndex((i) => (i + 1) % slashCandidates.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSlashIndex(
                    (i) => (i - 1 + slashCandidates.length) % slashCandidates.length,
                  );
                  return;
                }
                if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  const chosen = slashCandidates[slashIndex];
                  if (chosen) applySlashCommand(chosen);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setSlashQuery(null);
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
                ? "回复中…输入下一句按 Enter 排队，Esc 停止"
                : composerQuote
                  ? "输入针对这条引用的追问…"
                  : activeTopic !== "all"
                    ? workerBots.length > 0
                      ? `在「${activeTopicObj.name}」下对话，@ 成员，/ 指令…`
                      : `在「${activeTopicObj.name}」下对话，/ 指令…`
                    : workerBots.length > 0
                      ? "给 Lila 发消息，@ 成员，/ 指令…"
                      : "给 Lila 发消息，/ 指令…"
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
                  size="sm"
                  className="h-7 gap-1.5 px-2.5 text-xs"
                  onClick={() => openAppSettings("models")}
                >
                  <KeyRoundIcon className="size-3.5" />
                  配置对话模型
                </Button>
                <span id="composer-model-status" className="text-xs text-muted-foreground">
                  {leadProvider ? `${leadProvider.name} 需要 API Key` : "请选择对话使用的服务商"}
                </span>
              </div>
            ) : (
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                {/* Active topic indicator pill (only shown when explicitly filtered to a topic) */}
                {activeTopic !== "all" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 bg-info/10 px-2 text-xs font-normal text-info-foreground hover:bg-info/15 hover:text-info-foreground"
                    title="点击退出当前主题限定"
                    onClick={() => setActiveTopic("all")}
                  >
                    <StatusDot tone={activeTopicObj.dot} />
                    <span className="max-w-[96px] truncate">{activeTopicObj.name}</span>
                    <XIcon className="size-3 opacity-75" />
                  </Button>
                )}

                {/* @Member picker */}
                {workerBots.length > 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 px-2 text-xs font-normal text-muted-foreground"
                        />
                      }
                    >
                      <AtSignIcon className="size-3.5" />
                      成员
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" side="top">
                      {workerBots.map((bot) => (
                        <DropdownMenuItem
                          key={bot.id}
                          onClick={() => mentionMember(bot.name)}
                          className="gap-2 text-sm"
                        >
                          <span className="font-medium">@{bot.name}</span>
                          <span className="text-xs text-muted-foreground">{bot.role}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                {/* /Slash commands trigger */}
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1 px-2 text-xs font-normal text-muted-foreground"
                      />
                    }
                  >
                    <SlashIcon className="size-3.5" />
                    指令
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" side="top" className="w-64">
                    {slashCommands.map((item) => {
                      const Icon = item.icon;
                      return (
                        <DropdownMenuItem
                          key={item.id}
                          onClick={() => applySlashCommand(item)}
                          className="gap-2 text-sm"
                        >
                          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="font-medium">{item.cmd}</span>
                          <span className="ml-auto truncate text-xs text-muted-foreground">
                            {item.label}
                          </span>
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}

            <div className="flex shrink-0 items-center gap-1.5">
              {isStreaming && canSend && !needsModel && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 rounded-lg px-2.5 text-xs"
                  onClick={handleSubmit}
                  title="加入待发队列，当前回复完成后按顺序自动发出"
                >
                  <ClockIcon className="size-3.5" />
                  <span>排队</span>
                </Button>
              )}
              {isStreaming ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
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
                  disabled={!canSend || sending || needsModel}
                  aria-label={sending ? "正在发送消息" : "发送消息"}
                >
                  {sending ? <Spinner /> : <ArrowUpIcon className="size-4" />}
                </Button>
              )}
            </div>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </div>
  );
}
