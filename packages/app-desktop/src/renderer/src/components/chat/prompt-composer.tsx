import { ChatGptQuotaButton } from "@/components/overlays/chatgpt-quota";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { formatQuotedMessageContent } from "@/store/workspace-store";
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  AtSignIcon,
  BookOpenIcon,
  ClockIcon,
  FolderInputIcon,
  KeyRoundIcon,
  PaperclipIcon,
  PencilIcon,
  PlugIcon,
  QuoteIcon,
  RotateCcwIcon,
  RotateCwIcon,
  SearchIcon,
  SlashIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  formatFileSize,
  getAttachmentIcon,
  ImageLightboxDialog,
  type PreviewImageTarget,
} from "@/components/chat/attachment-preview";
import { StatusDot } from "@/components/icons/brand-icons";
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@/components/ui/attachment";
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
import { isMacPlatform, SHORTCUTS } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import {
  type ComposerAttachment,
  type QueuedMessageItem,
  isDesktopOffline,
  selectLeadProvider,
  useActiveSpace,
  useWorkspaceStore,
} from "@/store/workspace-store";

const EMPTY_QUEUE: QueuedMessageItem[] = [];
const EMPTY_ATTACHMENTS: ComposerAttachment[] = [];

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
  const offline = useWorkspaceStore(isDesktopOffline);
  const filter = useWorkspaceStore((s) => s.activeTopic);
  const draftTopic = useWorkspaceStore((s) => s.draftTopics[s.activeSpaceId]);
  const activeTopic = draftTopic ?? filter;
  const setDraftTopic = useWorkspaceStore((s) => s.setDraftTopic);
  const setActiveTopic = useWorkspaceStore((s) => s.setActiveTopic);
  const composerText = useWorkspaceStore((s) => s.draftsBySpace[s.activeSpaceId] ?? "");
  const composerQuote = useWorkspaceStore((s) => s.quoteBySpace[s.activeSpaceId] ?? null);
  const composerAttachments = useWorkspaceStore(
    (s) => s.attachmentsBySpace[s.activeSpaceId] ?? EMPTY_ATTACHMENTS,
  );
  const queuedMessages = useWorkspaceStore(
    (s) => s.queuedMessagesBySpace[s.activeSpaceId] ?? EMPTY_QUEUE,
  );
  const sending = useWorkspaceStore((s) => s.sendingBySpace[s.activeSpaceId] ?? false);
  const composerFocusNonce = useWorkspaceStore((s) => s.composerFocusNonce);
  const setComposerText = useWorkspaceStore((s) => s.setComposerText);
  const clearComposerQuote = useWorkspaceStore((s) => s.clearComposerQuote);
  const addComposerFiles = useWorkspaceStore((s) => s.addComposerFiles);
  const removeComposerAttachment = useWorkspaceStore((s) => s.removeComposerAttachment);
  const retryComposerAttachment = useWorkspaceStore((s) => s.retryComposerAttachment);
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

  const returnToFeed = useWorkspaceStore((s) => s.returnToFeed === s.activeSpaceId);
  const returnToFeedContext = useWorkspaceStore((s) =>
    s.returnToFeedContext?.spaceId === s.activeSpaceId ? s.returnToFeedContext : undefined,
  );
  const [checkId, setCheckId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const checkDelivery = async (id: string) => {
    setCheckId(id);
    setChecking(true);
    try {
      await useWorkspaceStore.getState().checkQueuedMessage(id);
    } finally {
      setChecking(false);
    }
  };
  const check = queuedMessages.find((q) => q.id === checkId && q.uncertain);
  const matches = check
    ? space.messages.filter(
        (m) =>
          m.kind === "user" &&
          m.content.trim() === formatQuotedMessageContent(check.quote, check.text).trim(),
      )
    : [];
  const switchDraft = (id: string) => {
    const s = useWorkspaceStore.getState();
    if (composerText.trim() || composerQuote || composerAttachments.length) {
      s.queueMessage(composerText, true);
    }
    s.popQueuedMessageToDraft(id);
    textareaRef.current?.focus();
  };

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStart, setMentionStart] = useState<number>(-1);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [previewImage, setPreviewImage] = useState<PreviewImageTarget | null>(null);

  const hasDraft = composerText.trim().length > 0;
  const hasUnreadyAttachments = composerAttachments.some(
    (a) => a.status !== "ready" || !a.attachmentId,
  );
  const hasReadyAttachments = composerAttachments.some(
    (a) => a.status === "ready" && Boolean(a.attachmentId),
  );
  const missingTopic = activeTopic !== "all" && !space.topics.some((t) => t.id === activeTopic);
  const canSend =
    (hasDraft || composerQuote !== null || hasReadyAttachments) &&
    !hasUnreadyAttachments && !offline && !missingTopic && !sending;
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

  const insertFilePaths = (files: File[]) => {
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

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const items = Array.from(e.dataTransfer.items ?? []);
    const allFiles = Array.from(e.dataTransfer.files);
    if (allFiles.length === 0) return;

    if (e.altKey) {
      insertFilePaths(allFiles);
      return;
    }

    const regularFiles: File[] = [];
    const folderFiles: File[] = [];
    if (items.length === allFiles.length && items.length > 0) {
      items.forEach((item, idx) => {
        const file = allFiles[idx]!;
        const entry = (
          item as DataTransferItem & {
            webkitGetAsEntry?: () => { isDirectory?: boolean } | null;
          }
        ).webkitGetAsEntry?.();
        if (entry?.isDirectory) {
          folderFiles.push(file);
        } else {
          regularFiles.push(file);
        }
      });
    } else {
      for (const file of allFiles) {
        if (file.size === 0 && !file.type) {
          folderFiles.push(file);
        } else {
          regularFiles.push(file);
        }
      }
    }

    if (regularFiles.length > 0) {
      addComposerFiles(regularFiles);
    }
    if (folderFiles.length > 0) {
      insertFilePaths(folderFiles);
    }
    textareaRef.current?.focus();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const clipboardItems = Array.from(e.clipboardData?.items ?? []);
    const files: File[] = [];
    for (const item of clipboardItems) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length === 0 && e.clipboardData?.files?.length) {
      files.push(...Array.from(e.clipboardData.files));
    }
    if (files.length === 0) return;
    e.preventDefault();
    addComposerFiles(files);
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
        {returnToFeed && (
          <div className="mb-1.5 flex items-center justify-between gap-2 rounded-xl bg-info/10 px-3 py-1.5 text-xs text-info-foreground ring-1 ring-info/25">
            <span className="min-w-0 truncate">
              {returnToFeedContext?.label
                ? `来自「${returnToFeedContext.label}」${returnToFeedContext.actionHint ? ` · ${returnToFeedContext.actionHint}` : ""}，按 Enter 发送给 Lila`
                : "已从外部动态带入上下文，确认后按 Enter 发送给 Lila"}
            </span>
            <Button
              size="xs"
              variant="ghost"
              className="h-6 shrink-0 gap-1 rounded-md px-2 text-xs text-info-foreground hover:bg-info/15 hover:text-info-foreground"
              onClick={() => useWorkspaceStore.getState().setView("feed")}
            >
              <ArrowLeftIcon className="size-3" />
              <span>返回外部动态</span>
            </Button>
          </div>
        )}
        <Dialog
          open={!!check}
          onOpenChange={(open) => {
            if (!open) setCheckId(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{checking ? "正在核对原消息…" : "核对发送记录"}</DialogTitle>
              <DialogDescription>
                对比当前空间最近加载的消息。相同文字可能来自其他请求，重发前请核对时间和附件。
              </DialogDescription>
            </DialogHeader>
            {check && (
              <>
                <div className="max-h-60 overflow-auto wrap-anywhere text-sm">
                  <p className="text-xs text-muted-foreground">
                    {new Date(check.createdAt).toLocaleString()} · {check.topicName ?? "通用"}
                  </p>
                  <p className="whitespace-pre-wrap">
                    {formatQuotedMessageContent(check.quote, check.text)}
                  </p>
                  {check.attachments?.map((a) => (
                    <div key={a.id}>{a.name}</div>
                  ))}
                  <p className="mt-3 font-medium">
                    {matches.length ? "相同文字的记录" : "当前记录中没有匹配项，仍可能已送达"}
                  </p>
                  {matches
                    .slice(-5)
                    .reverse()
                    .map(
                      (m) =>
                        m.kind === "user" && (
                          <p key={m.id}>
                            {m.createdAt ? new Date(m.createdAt).toLocaleString() : m.time} ·{" "}
                            {space.topics.find((t) => t.id === m.topic)?.name ?? "通用"}{" "}
                            {m.attachments?.map((a) => a.name).join("、")}
                          </p>
                        ),
                    )}
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setCheckId(null)}>
                    暂不处理
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={checking}
                    onClick={() => {
                      removeQueuedMessage(check.id);
                      setCheckId(null);
                    }}
                  >
                    确认已送达
                  </Button>
                  <Button
                    disabled={
                      checking ||
                      offline ||
                      sending ||
                      isStreaming ||
                      queuedMessages.some((q) => q.sending)
                    }
                    onClick={() => {
                      retryQueuedMessage(check.id);
                      setCheckId(null);
                    }}
                  >
                    仍然重发
                  </Button>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>
        {/* Queued / parked messages list above composer with clear visual separation */}
        {queuedMessages.length > 0 && (
          <div className="mb-1.5 flex max-h-36 flex-col gap-1 overflow-y-auto">
            {queuedMessages.map((qItem, idx) => (
              <div
                key={qItem.id}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs ring-1",
                  qItem.error
                    ? "bg-destructive/10 ring-destructive/35"
                    : qItem.uncertain
                      ? "bg-warning/10 ring-warning/35"
                      : qItem.parked
                        ? "bg-info/10 ring-info/30"
                        : "bg-surface ring-border",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                  {qItem.sending ? (
                    <Spinner className="size-3.5 shrink-0 text-info-foreground" />
                  ) : qItem.error ? (
                    <AlertCircleIcon className="size-3.5 shrink-0 text-destructive-foreground" />
                  ) : qItem.uncertain ? (
                    <AlertCircleIcon className="size-3.5 shrink-0 text-warning-foreground" />
                  ) : (
                    <ClockIcon className="size-3.5 shrink-0 text-info-foreground" />
                  )}
                  <span className="shrink-0 font-medium text-foreground">
                    {qItem.parked
                      ? "新请求已暂存："
                      : qItem.sending
                        ? "发送中："
                        : qItem.paused && !qItem.error
                          ? "已暂停："
                          : qItem.uncertain
                            ? "待核对："
                            : qItem.error
                              ? "发送失败："
                              : queuedMessages.length > 1
                                ? `待发 #${idx + 1}：`
                                : "待发送："}
                  </span>
                  {qItem.topicName && (
                    <span className="max-w-28 truncate rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                      {qItem.topicName}
                    </span>
                  )}
                  <span className="truncate">
                    {qItem.text ||
                      (qItem.attachments && qItem.attachments.length > 0
                        ? `[${qItem.attachments.length} 个附件] ${qItem.attachments.map((a) => a.name).join("、")}`
                        : qItem.quote
                          ? `引用：${qItem.quote.snippet}`
                          : "")}
                  </span>
                  {qItem.text && qItem.attachments && qItem.attachments.length > 0 && (
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                      {qItem.attachments.length} 个附件
                    </span>
                  )}
                  {qItem.error && (
                    <span className="max-w-32 truncate text-destructive-foreground" title={qItem.error}>
                      {qItem.error}
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {qItem.parked ? (
                    <>
                      <Button variant="ghost" size="xs" onClick={() => switchDraft(qItem.id)}>
                        切换到此草稿
                      </Button>
                      {!qItem.attachments?.length && !qItem.quote && (
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            useWorkspaceStore
                              .getState()
                              .fillComposer(qItem.text, { mode: "append" });
                            removeQueuedMessage(qItem.id);
                          }}
                        >
                          追加
                        </Button>
                      )}
                    </>
                  ) : (
                    (qItem.error || qItem.paused) &&
                    !qItem.sending && (
                      <Button
                        disabled={
                          !qItem.uncertain &&
                          (offline ||
                            isStreaming ||
                            sending ||
                            queuedMessages.some((q) => q.sending))
                        }
                        type="button"
                        variant="ghost"
                        size="xs"
                        className="h-6 rounded-md px-2 text-xs text-info-foreground hover:text-info-foreground"
                        onClick={() =>
                          qItem.uncertain
                            ? void checkDelivery(qItem.id)
                            : retryQueuedMessage(qItem.id)
                        }
                      >
                        {qItem.uncertain ? "查看发送记录" : qItem.error ? "重新发送" : "继续发送"}
                      </Button>
                    )
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={qItem.sending}
                    className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                    hidden={qItem.parked || qItem.uncertain}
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
                    aria-label={qItem.parked ? "丢弃草稿" : "取消待发消息"}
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
              <span>
                松手添加为图片或文件附件（按住 {isMacPlatform() ? "Option" : "Alt"} 仅插入路径）
              </span>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const selected = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (selected.length > 0) {
                addComposerFiles(selected);
                textareaRef.current?.focus();
              }
            }}
          />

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

          {/* Pending image & file attachments strip */}
          {composerAttachments.length > 0 && (
            <div className="px-3 pt-2.5">
              <AttachmentGroup className="gap-2 py-0.5">
                {composerAttachments.map((att) => {
                  const Icon = getAttachmentIcon(att.name, att.mediaType);
                  const attState =
                    att.status === "uploading"
                      ? "uploading"
                      : att.status === "error"
                        ? "error"
                        : "done";
                  return (
                    <Attachment
                      key={att.localId}
                      size="sm"
                      state={attState}
                      className="max-w-[240px]"
                    >
                      {att.kind === "image" && att.previewUrl && (
                        <AttachmentTrigger
                          aria-label={`预览图片 ${att.name}`}
                          onClick={() =>
                            setPreviewImage({
                              src: att.previewUrl!,
                              name: att.name,
                              size: att.size,
                            })
                          }
                        />
                      )}
                      <AttachmentMedia
                        variant={att.kind === "image" && att.previewUrl ? "image" : "icon"}
                      >
                        {att.status === "uploading" ? (
                          <Spinner className="size-3.5" />
                        ) : att.kind === "image" && att.previewUrl ? (
                          <img src={att.previewUrl} alt={att.name} />
                        ) : (
                          <Icon />
                        )}
                      </AttachmentMedia>
                      <AttachmentContent>
                        <AttachmentTitle>{att.name}</AttachmentTitle>
                        <AttachmentDescription>
                          {att.status === "waiting" ? "等待重连上传" : att.status === "uploading"
                            ? "上传中…"
                            : att.status === "error"
                              ? att.error || "上传失败"
                              : formatFileSize(att.size)}
                        </AttachmentDescription>
                      </AttachmentContent>
                      <AttachmentActions>
                        {att.status === "error" && !offline && att.file && (
                          <AttachmentAction
                            aria-label={`重试上传 ${att.name}`}
                            title="重试上传"
                            onClick={() => retryComposerAttachment(att.localId)}
                          >
                            <RotateCwIcon className="size-3.5" />
                          </AttachmentAction>
                        )}
                        <AttachmentAction
                          aria-label={`移除附件 ${att.name}`}
                          title="移除附件"
                          onClick={() => removeComposerAttachment(att.localId)}
                        >
                          <XIcon className="size-3.5" />
                        </AttachmentAction>
                      </AttachmentActions>
                    </Attachment>
                  );
                })}
              </AttachmentGroup>
            </div>
          )}

          <InputGroupTextarea
            ref={textareaRef}
            rows={1}
            value={composerText}
            onPaste={handlePaste}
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
                  e.stopPropagation();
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
                  e.stopPropagation();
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
            id="composer-input"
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
                  {leadProvider?.kind === "chatgpt" ? "请重新登录 ChatGPT" : leadProvider ? `${leadProvider.name} 需要 API Key` : "请选择对话使用的服务商"}
                </span>
              </div>
            ) : (
              <div className="flex min-w-0 flex-wrap items-center gap-1">
                {leadProvider?.kind === "chatgpt" && (
                  <ChatGptQuotaButton key={leadProvider.id} provider={leadProvider} />
                )}
                {(activeTopic !== "all" || (draftTopic !== filter && draftTopic !== undefined)) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger render={
                      <Button type="button" variant="ghost" size="sm"
                        className="h-7 gap-1 rounded-lg bg-info/10 px-2 text-xs text-info-foreground hover:bg-info/15 hover:text-info-foreground"
                        title="选择本条消息的归属主题" />
                    }>
                      <StatusDot tone={activeTopicObj.dot} />
                      <span className="max-w-36 truncate">
                        {missingTopic
                          ? "原主题不可用，请重选"
                          : `发送至：${activeTopic === "all" ? "通用" : activeTopicObj.name}`}
                      </span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" side="top">
                      {!missingTopic && draftTopic !== undefined && draftTopic !== filter && (
                        <DropdownMenuItem
                          className="text-xs text-info-foreground"
                          onClick={() => setActiveTopic(draftTopic)}
                        >
                          切回「{activeTopic === "all" ? "全部主题" : activeTopicObj.name}」视图
                        </DropdownMenuItem>
                      )}
                      {space.topics.map((topic) => (
                        <DropdownMenuItem
                          key={topic.id}
                          onClick={() =>
                            draftTopic === undefined ? setActiveTopic(topic.id) : setDraftTopic(topic.id)
                          }
                        >
                          {topic.id === "all" ? "通用（不归属主题）" : topic.name}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}

                {/* Attach images or files */}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs font-normal text-muted-foreground"
                  title="添加图片或文件（也支持直接拖拽或粘贴截图）"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <PaperclipIcon className="size-3.5" />
                  附件
                </Button>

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
                  disabled={offline}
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
                  title={offline ? "连接恢复后即可发送" : hasUnreadyAttachments ? "请先完成附件上传" : "发送消息"}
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
      <ImageLightboxDialog
        image={previewImage}
        onClose={() => setPreviewImage(null)}
      />
    </div>
  );
}
