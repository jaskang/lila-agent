import type {
  ExternalEventRecord,
  SpaceHistorySearchResult,
  SpaceMemory,
  SpaceMessage,
} from "@lila/protocol";
import {
  ArrowLeftIcon,
  BookOpenIcon,
  ExternalLinkIcon,
  LayersIcon,
  LayoutGridIcon,
  MessageSquareIcon,
  MoonIcon,
  PlugIcon,
  QuoteIcon,
  RssIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { MarkdownContent } from "@/components/chat/markdown-content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { formatShortcut, SHORTCUTS } from "@/lib/shortcuts";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

type SearchScope = "current" | "all";

type ScopedMessage = SpaceMessage & { spaceName?: string };
type ScopedMemory = SpaceMemory & { spaceName?: string };
type ScopedEvent = ExternalEventRecord & { spaceName?: string };

type HistoryResponse = {
  query: string;
  scope: SearchScope;
  messages: ScopedMessage[];
  memories: ScopedMemory[];
  events: ScopedEvent[];
  failed: boolean;
};

function highlightMatch(text: string, query: string): ReactNode {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return text;
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark
        key={i}
        className="rounded-xs bg-warning/25 px-0.5 text-foreground"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

const timestamp = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function SpaceSearchDialog({ open }: { open: boolean }) {
  const space = useActiveSpace();
  const spaces = useWorkspaceStore((s) => s.spaces);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const searchTrigger = useWorkspaceStore((s) => s.searchTrigger);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setActiveSpace = useWorkspaceStore((s) => s.setActiveSpace);
  const openMemoriesView = useWorkspaceStore((s) => s.openMemoriesView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const setView = useWorkspaceStore((s) => s.setView);
  const openTaskSheet = useWorkspaceStore((s) => s.openTaskSheet);
  const openSourceMessage = useWorkspaceStore((s) => s.openSourceMessage);
  const jumpToElement = useWorkspaceStore((s) => s.jumpToElement);
  const setComposerQuote = useWorkspaceStore((s) => s.setComposerQuote);
  const dark = useWorkspaceStore((s) => s.dark);
  const setThemeMode = useWorkspaceStore((s) => s.setThemeMode);
  const searchSpaceHistory = useWorkspaceStore((s) => s.searchSpaceHistory);

  const quoting = useRef(false);
  const [input, setInput] = useState("");
  const [searchScope, setSearchScope] = useState<SearchScope>("current");
  const [response, setResponse] = useState<HistoryResponse | null>(null);
  const [preview, setPreview] = useState<{
    kind: "event" | "memory";
    title: string;
    body: string;
    id: string;
    spaceId: string;
    spaceName?: string;
    connectorId?: string;
  } | null>(null);
  const [message, setMessage] = useState<ScopedMessage | null>(null);
  const query = input.trim();

  useEffect(() => {
    if (!open || !query || coreStatus !== "connected") return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        if (searchScope === "current" || spaces.length <= 1) {
          const result = await searchSpaceHistory(space.id, query);
          if (!cancelled) {
            setResponse({
              query,
              scope: searchScope,
              messages: result?.messages ?? [],
              memories: result?.memories ?? [],
              events: result?.events ?? [],
              failed: result === null,
            });
          }
          return;
        }
        const results = await Promise.all(
          spaces.map(async (sp) => {
            try {
              const res: SpaceHistorySearchResult | null = await searchSpaceHistory(
                sp.id,
                query,
              );
              return { sp, res };
            } catch {
              return { sp, res: null };
            }
          }),
        );
        if (cancelled) return;
        const allMessages: ScopedMessage[] = [];
        const allMemories: ScopedMemory[] = [];
        const allEvents: ScopedEvent[] = [];
        let anyOk = false;
        for (const { sp, res } of results) {
          if (!res) continue;
          anyOk = true;
          for (const m of res.messages ?? []) allMessages.push({ ...m, spaceName: sp.name });
          for (const mem of res.memories ?? []) allMemories.push({ ...mem, spaceName: sp.name });
          for (const ev of res.events ?? []) allEvents.push({ ...ev, spaceName: sp.name });
        }
        allMessages.sort(
          (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
        );
        allEvents.sort(
          (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
        );
        setResponse({
          query,
          scope: searchScope,
          messages: allMessages.slice(0, 20),
          memories: allMemories.slice(0, 20),
          events: allEvents.slice(0, 20),
          failed: !anyOk,
        });
      } catch {
        if (!cancelled) {
          setResponse({
            query,
            scope: searchScope,
            messages: [],
            memories: [],
            events: [],
            failed: true,
          });
        }
      }
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [coreStatus, open, query, searchScope, searchSpaceHistory, space.id, spaces]);

  const currentResponse =
    response?.query === query && response?.scope === searchScope ? response : null;
  const memories = currentResponse?.memories ?? [];
  const messages = currentResponse?.messages ?? [];
  const events = currentResponse?.events ?? [];
  const close = () => setActiveDialog(null);
  const taskId =
    space.bots.find((bot) => bot.taskId)?.taskId ??
    space.artifacts.find((artifact) => artifact.taskId)?.taskId;

  const otherSpaces = spaces
    .filter((sp) => sp.id !== space.id)
    .filter((sp) =>
      !query ||
      query
        .toLowerCase()
        .split(/\s+/)
        .every((word) => `切换空间 ${sp.name}`.toLowerCase().includes(word)),
    );

  const commands: Array<{
    label: string;
    icon: typeof BookOpenIcon;
    shortcut?: string;
    run: () => void;
  }> = [
    { label: "对话", icon: MessageSquareIcon, run: () => setView("chat") },
    { label: "空间设置", icon: SlidersHorizontalIcon, run: () => setView("space-settings") },
    { label: "管理空间记忆", icon: BookOpenIcon, run: () => openMemoriesView() },
    { label: "外部动态", aliases: "查看动态与简报", icon: RssIcon, run: () => setView("feed") },
    { label: "空间连接", aliases: "配置空间数据源 连接工具", icon: SlidersHorizontalIcon, run: () => setView("scopes") },
    { label: "应用设置 · 模型与 Agent", aliases: "模型设置 模型与路由 API Key 密钥 外部 Agent agy codex", icon: LayersIcon, shortcut: SHORTCUTS.settings(), run: () => openAppSettings("models") },
    { label: "应用设置 · 连接账号", icon: PlugIcon, run: () => openAppSettings("accounts") },
    { label: "应用设置 · 工具与技能", icon: PlugIcon, run: () => openAppSettings("tools") },
    ...(taskId
      ? [{ label: "查看任务轨迹", icon: TerminalIcon, run: () => openTaskSheet(taskId) }]
      : []),
    {
      label: dark ? "切换到浅色主题" : "切换到深色主题",
      aliases: "切换浅色 深色 主题 外观",
      icon: MoonIcon,
      run: () => setThemeMode(dark ? "light" : "dark"),
    },
  ].filter(({ label, aliases }) =>
    query
      .toLowerCase()
      .split(/\s+/)
      .every((word) => (`${label} ${aliases ?? ""}`).toLowerCase().includes(word)),
  );

  const status =
    query &&
    (coreStatus !== "connected"
      ? "重新连接后可搜索空间历史与外部动态"
      : !currentResponse
        ? "正在搜索…"
        : currentResponse.failed
          ? "暂时无法搜索空间历史，请稍后再试"
          : !memories.length &&
              !messages.length &&
              !events.length &&
              !commands.length &&
              !otherSpaces.length
            ? "未找到匹配结果"
            : "");
  const sender =
    message?.senderType === "user"
      ? "你"
      : (space.bots.find((bot) => bot.id === message?.senderBotId)?.name ??
        (message?.senderType === "lead" ? "Lila" : space.name));

  return (
    <CommandDialog
      open={open}
      finalFocus={() =>
        quoting.current
          ? (document.getElementById("composer-input") ?? true)
          : searchTrigger?.isConnected
            ? searchTrigger
            : true
      }
      onOpenChange={(open) => {
        if (!open) close();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) {
          quoting.current = false;
          setInput("");
          setResponse(null);
          setMessage(null);
          setPreview(null);
        }
      }}
      title={preview ? "查看内容" : message ? "历史消息" : "搜索与命令"}
      description={
        message
          ? "历史消息的原文"
          : `搜索「${space.name}」的对话、记忆、外部动态，或切换空间`
      }
    >
      {preview ? (
        <div className="flex max-h-[60vh] flex-col gap-3 p-4">
          <div className="flex justify-between gap-2">
            <Button size="sm" variant="ghost" autoFocus onClick={() => setPreview(null)}>
              <ArrowLeftIcon />
              返回搜索
            </Button>
            {preview.kind === "memory" ? (
              <Button
                size="sm"
                onClick={() => {
                  close();
                  if (preview.spaceId !== space.id) setActiveSpace(preview.spaceId);
                  openMemoriesView(preview.id);
                }}
              >
                编辑记忆
              </Button>
            ) : (
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    close();
                    if (preview.spaceId !== space.id) setActiveSpace(preview.spaceId);
                    useWorkspaceStore.setState({ eventTargetId: preview.id });
                    setView("feed");
                  }}
                >
                  <ExternalLinkIcon className="size-3.5" />
                  <span>在动态中查看</span>
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    quoting.current = true;
                    close();
                    if (preview.spaceId !== space.id) setActiveSpace(preview.spaceId);
                    setComposerQuote({
                      label: preview.title,
                      snippet: preview.body.slice(0, 140),
                      fullText: preview.body,
                      sourceId: preview.id,
                      sourceKind: "event",
                    });
                  }}
                >
                  引用追问
                </Button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <strong className="wrap-anywhere">{highlightMatch(preview.title, query)}</strong>
            {preview.spaceName && searchScope === "all" && (
              <Badge variant="secondary" className="text-xs">
                {preview.spaceName}
              </Badge>
            )}
          </div>
          <p className="select-text overflow-auto whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed">
            {highlightMatch(preview.body, query)}
          </p>
        </div>
      ) : message ? (
        <div className="flex max-h-[55vh] min-w-0 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border p-2">
            <Button autoFocus variant="ghost" size="sm" onClick={() => setMessage(null)}>
              <ArrowLeftIcon data-icon="inline-start" />
              返回搜索
            </Button>
            <div className="flex items-center gap-1.5">
              {message.archivedInSummaryId && <Badge variant="secondary">已归档</Badge>}
              <Button
                variant="outline"
                size="xs"
                className="h-7 gap-1 rounded-md px-2.5 text-xs"
                onClick={() => {
                  const targetMsgId = message.id;
                  const targetSpaceId = message.spaceId;
                  const loadedInSpace = spaces
                    .find((sp) => sp.id === targetSpaceId)
                    ?.messages.some((m) => m.id === targetMsgId);
                  close();
                  if (loadedInSpace) {
                    jumpToElement(`msg-${targetMsgId}`, {
                      spaceId: targetSpaceId,
                      clearTopic: true,
                    });
                  } else {
                    if (targetSpaceId !== space.id) setActiveSpace(targetSpaceId);
                    void openSourceMessage(targetMsgId);
                  }
                }}
              >
                <MessageSquareIcon className="size-3" />
                <span>查看上下文</span>
              </Button>
              <Button
                variant="secondary"
                size="xs"
                className="h-7 gap-1 rounded-md px-2.5 text-xs"
                onClick={() => {
                  const trimmed = message.content.trim();
                  const snippet = trimmed.slice(0, 140).replace(/\n+/g, " ");
                  quoting.current = true;
                  close();
                  if (message.spaceId !== space.id) setActiveSpace(message.spaceId);
                  setComposerQuote({
                    label: `${sender} 的历史消息`,
                    snippet: `${snippet}${trimmed.length > 140 ? "…" : ""}`,
                    fullText: trimmed,
                    sourceId: message.id,
                    sourceKind: "message",
                  });
                }}
              >
                <QuoteIcon className="size-3" />
                <span>引用追问</span>
              </Button>
            </div>
          </div>
          <div className="min-h-0 overflow-auto px-4 py-3">
            <p className="mb-2 flex flex-wrap items-baseline gap-2 text-sm font-medium">
              {sender}
              {message.spaceName && searchScope === "all" && (
                <Badge variant="secondary" className="text-xs font-normal">
                  {message.spaceName}
                </Badge>
              )}
              <time
                className="text-xs font-normal text-muted-foreground"
                dateTime={message.createdAt}
              >
                {timestamp.format(new Date(message.createdAt))}
              </time>
            </p>
            {message.senderType === "user" ? (
              <p className="select-text text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
                {highlightMatch(message.content, query)}
              </p>
            ) : (
              <MarkdownContent content={message.content} />
            )}
          </div>
        </div>
      ) : (
        <Command shouldFilter={false}>
          <CommandInput
            autoFocus
            value={input}
            onValueChange={(value) => {
              if (value.trim() !== query) setResponse(null);
              setInput(value);
            }}
            placeholder={
              searchScope === "all"
                ? "搜索全部空间的对话、记忆、外部动态，或执行命令…"
                : `搜索「${space.name}」对话、记忆、外部动态，或切空间…`
            }
          />
          {spaces.length > 1 && (
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5 text-xs">
              <span className="text-muted-foreground">搜索范围</span>
              <div className="inline-flex items-center gap-1 rounded-lg bg-surface p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    if (searchScope !== "current") {
                      setResponse(null);
                      setSearchScope("current");
                    }
                  }}
                  className={
                    searchScope === "current"
                      ? "rounded-md bg-background px-2 py-0.5 font-medium text-foreground shadow-2xs"
                      : "rounded-md px-2 py-0.5 text-muted-foreground hover:text-foreground"
                  }
                >
                  当前空间（{space.name}）
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (searchScope !== "all") {
                      setResponse(null);
                      setSearchScope("all");
                    }
                  }}
                  className={
                    searchScope === "all"
                      ? "rounded-md bg-background px-2 py-0.5 font-medium text-foreground shadow-2xs"
                      : "rounded-md px-2 py-0.5 text-muted-foreground hover:text-foreground"
                  }
                >
                  全部空间 ({spaces.length})
                </button>
              </div>
            </div>
          )}
          <CommandList label="搜索结果">
            {status && (
              <p role="status" className="px-3 py-5 text-center text-sm text-muted-foreground">
                {status}
              </p>
            )}
            {commands.length > 0 && (
              <CommandGroup heading="快捷跳转">
                {commands.map(({ label, icon: Icon, shortcut, run }) => (
                  <CommandItem
                    key={label}
                    value={label}
                    onSelect={() => {
                      close();
                      run();
                    }}
                  >
                    <Icon />
                    <span className="flex-1 truncate">{label}</span>
                    {shortcut && <Kbd>{shortcut}</Kbd>}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {messages.length > 0 && (
              <CommandGroup heading="历史消息">
                {messages.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`message-${item.id}`}
                    onSelect={() => setMessage(item)}
                  >
                    <MessageSquareIcon />
                    <span className="min-w-0 flex-1 truncate">
                      {highlightMatch(item.content, query)}
                    </span>
                    {searchScope === "all" && item.spaceName && (
                      <Badge variant="secondary" className="shrink-0 text-xs font-normal">
                        {item.spaceName}
                      </Badge>
                    )}
                    {item.archivedInSummaryId && (
                      <span className="text-xs text-muted-foreground">已归档</span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {memories.length > 0 && (
              <CommandGroup heading="空间记忆">
                {memories.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`memory-${item.id}`}
                    onSelect={() =>
                      setPreview({
                        kind: "memory",
                        title: item.title,
                        body: item.content,
                        id: item.id,
                        spaceId: item.spaceId,
                        spaceName: item.spaceName,
                      })
                    }
                  >
                    <BookOpenIcon />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {highlightMatch(item.title, query)}
                    </span>
                    <span className="max-w-1/2 truncate text-xs text-muted-foreground">
                      {highlightMatch(item.content, query)}
                    </span>
                    {searchScope === "all" && item.spaceName && (
                      <Badge variant="secondary" className="shrink-0 text-xs font-normal">
                        {item.spaceName}
                      </Badge>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {events.length > 0 && (
              <CommandGroup heading="外部动态">
                {events.map((ev) => (
                  <CommandItem
                    key={ev.id}
                    value={`event-${ev.id}`}
                    onSelect={() =>
                      setPreview({
                        kind: "event",
                        title: ev.connectorId + " · " + ev.author,
                        body: [ev.title, ev.body].filter(Boolean).join("\n\n"),
                        id: ev.id,
                        spaceId: ev.spaceId,
                        spaceName: ev.spaceName,
                        connectorId: ev.connectorId,
                      })
                    }
                  >
                    <RssIcon />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {highlightMatch(ev.title ?? ev.body, query)}
                    </span>
                    {searchScope === "all" && ev.spaceName && (
                      <Badge variant="secondary" className="shrink-0 text-xs font-normal">
                        {ev.spaceName}
                      </Badge>
                    )}
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {ev.author}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {otherSpaces.length > 0 && (
              <CommandGroup heading="切换空间">
                {otherSpaces.map((sp) => {
                  const spaceIndex = spaces.findIndex((x) => x.id === sp.id);
                  return (
                    <CommandItem
                      key={sp.id}
                      value={`space-${sp.id}`}
                      onSelect={() => {
                        close();
                        setActiveSpace(sp.id);
                      }}
                    >
                      <LayoutGridIcon />
                      <span className="flex-1 truncate">切换到「{sp.name}」空间</span>
                      {spaceIndex >= 0 && spaceIndex < 9 && (
                        <Kbd>{formatShortcut(String(spaceIndex + 1))}</Kbd>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
            {!query && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Kbd>{SHORTCUTS.toggleLeft()}</Kbd>
                  <span>左栏</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>{SHORTCUTS.toggleRight()}</Kbd>
                  <span>右栏</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>{SHORTCUTS.focusComposer()}</Kbd>
                  <span>聚焦输入</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>{SHORTCUTS.settings()}</Kbd>
                  <span>应用设置</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>{SHORTCUTS.switchSpace()}</Kbd>
                  <span>切换空间</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>Esc</Kbd>
                  <span>停止生成</span>
                </span>
              </div>
            )}
          </CommandList>
        </Command>
      )}
    </CommandDialog>
  );
}
