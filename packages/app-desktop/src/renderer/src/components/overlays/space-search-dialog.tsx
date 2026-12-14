import type {
  ExternalEventRecord,
  SpaceHistorySearchResult,
  SpaceMessage,
} from "@lila/protocol";
import {
  ArrowLeftIcon,
  BookOpenIcon,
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
import { useEffect, useRef, useState } from "react";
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

type HistoryResponse = {
  query: string;
  result: SpaceHistorySearchResult | null;
};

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
  const setComposerQuote = useWorkspaceStore((s) => s.setComposerQuote);
  const setDark = useWorkspaceStore((s) => s.setDark);
  const searchSpaceHistory = useWorkspaceStore((s) => s.searchSpaceHistory);

  const quoting = useRef(false);
  const [input, setInput] = useState("");
  const [response, setResponse] = useState<HistoryResponse | null>(null);
  const [preview, setPreview] = useState<{
    kind: "event" | "memory";
    title: string;
    body: string;
    id: string;
  } | null>(null);
  const [message, setMessage] = useState<SpaceMessage | null>(null);
  const query = input.trim();

  useEffect(() => {
    if (!open || !query || coreStatus !== "connected") return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await searchSpaceHistory(space.id, query);
        if (!cancelled) setResponse({ query, result });
      } catch {
        if (!cancelled) setResponse({ query, result: null });
      }
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [coreStatus, open, query, searchSpaceHistory, space.id]);

  const currentResponse = response?.query === query ? response : null;
  const memories = currentResponse?.result?.memories ?? [];
  const messages = currentResponse?.result?.messages ?? [];
  const events: ExternalEventRecord[] = currentResponse?.result?.events ?? [];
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
    { label: "应用设置 · 模型设置", aliases: "模型与路由 API Key 密钥", icon: LayersIcon, shortcut: SHORTCUTS.settings(), run: () => openAppSettings("models") },
    { label: "应用设置 · 连接账号", icon: PlugIcon, run: () => openAppSettings("accounts") },
    { label: "应用设置 · 工具与技能", icon: PlugIcon, run: () => openAppSettings("tools") },
    ...(taskId
      ? [{ label: "查看任务轨迹", icon: TerminalIcon, run: () => openTaskSheet(taskId) }]
      : []),
    { label: "切换浅色 / 深色主题", icon: MoonIcon, run: () => setDark() },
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
        : !currentResponse.result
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
                  openMemoriesView(preview.id);
                }}
              >
                编辑记忆
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => {
                  quoting.current = true;
                  close();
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
            )}
          </div>
          <strong className="wrap-anywhere">{preview.title}</strong>
          <p className="overflow-auto whitespace-pre-wrap wrap-anywhere text-sm">{preview.body}</p>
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
                variant="secondary"
                size="xs"
                className="h-7 gap-1 rounded-md px-2.5 text-xs"
                onClick={() => {
                  const trimmed = message.content.trim();
                  const snippet = trimmed.slice(0, 140).replace(/\n+/g, " ");
                  quoting.current = true;
                  close();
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
              <time
                className="text-xs font-normal text-muted-foreground"
                dateTime={message.createdAt}
              >
                {timestamp.format(new Date(message.createdAt))}
              </time>
            </p>
            {message.senderType === "user" ? (
              <p className="select-text text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
                {message.content}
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
            placeholder={`搜索「${space.name}」对话、记忆、外部动态，或切空间…`}
          />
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
                    <span className="min-w-0 flex-1 truncate">{item.content}</span>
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
                      })
                    }
                  >
                    <BookOpenIcon />
                    <span className="min-w-0 flex-1 truncate font-medium">{item.title}</span>
                    <span className="max-w-1/2 truncate text-xs text-muted-foreground">
                      {item.content}
                    </span>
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
                      })
                    }
                  >
                    <RssIcon />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {ev.title ?? ev.body}
                    </span>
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
                  <span>收起左栏</span>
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
