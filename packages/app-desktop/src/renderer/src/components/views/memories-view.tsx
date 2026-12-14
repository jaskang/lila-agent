import { loadPreference } from "@/store/outbox";
import { useSessionValue } from "@/hooks/use-session-value";
import { useDraft } from "@/hooks/use-draft";
import { MEMORY_LIMITS, type MemoryCategory } from "@lila/protocol";
import {
  ArchiveIcon,
  CheckIcon,
  CornerDownLeftIcon,
  MessageSquareIcon,
  PencilIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react";
import { isDesktopOffline } from "@/store/workspace-store";
import { useMemo, useRef, useState } from "react";
import { StatusDot } from "@/components/icons/brand-icons";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  useActiveSpace,
  useWorkspaceStore,
  type SpaceMemory,
} from "@/store/workspace-store";

const CATEGORY_OPTIONS: Array<{ value: MemoryCategory; label: string }> = [
  { value: "rule", label: "规则" },
  { value: "contact", label: "联系人" },
  { value: "decision", label: "关键决策" },
  { value: "preference", label: "偏好" },
  { value: "fact", label: "事实" },
];

const summaryDateFormat = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

const shortDateFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
});

function inferQuickMemoryMeta(text: string): {
  title: string;
  category: MemoryCategory;
} {
  const cleaned = text.trim().replace(/\s+/g, " ");
  let category: MemoryCategory = "rule";
  if (/(联系人|邮箱|微信|电话|对接人|老板|经理)/.test(cleaned)) {
    category = "contact";
  } else if (/(决定|拍板|确认|定在|上线|截止|底线)/.test(cleaned)) {
    category = "decision";
  } else if (/(喜欢|偏好|习惯|语气|简洁|不要用|风格|默认用|先给结论)/.test(cleaned)) {
    category = "preference";
  } else if (/(每次|一律|必须|先给我|发前|规则|禁止|每周|每天)/.test(cleaned)) {
    category = "rule";
  } else {
    category = "fact";
  }

  const firstClause = cleaned.split(/[，。；：！？\n]/)[0]?.trim() || cleaned;
  const title =
    firstClause.length > 22 ? `${firstClause.slice(0, 22)}…` : firstClause;
  return { title, category };
}

function MemoryEditorCard({
  mem,
  isNew = false,
  topics,
  onSave,
  onCancel,
}: {
  mem: {
    id?: string;
    title: string;
    content: string;
    category?: MemoryCategory;
    topic: string;
    pinned: boolean;
  };
  isNew?: boolean;
  topics: Array<{ id: string; name: string }>;
  onSave: (patch: {
    id?: string;
    title: string;
    content: string;
    category: MemoryCategory;
    topicId: string | null;
    pinned: boolean;
  }) => Promise<string | null>;
  onCancel: () => void;
}) {
  const space = useActiveSpace();
  const [draft, update, clear] = useDraft("memory-editor:" + space.id + ":" + (mem.id ?? "new"), {
    title: mem.title,
    content: mem.content,
    category: mem.category ?? ("rule" as MemoryCategory),
    topicId: mem.topic || "all",
    pinned: mem.pinned,
  });
  const { title, content, category, topicId, pinned } = draft;
  const [saving, setSaving] = useState(false);
  const offline = useWorkspaceStore(isDesktopOffline);
  const tooLong = content.trim().length > MEMORY_LIMITS.content || title.trim().length > MEMORY_LIMITS.title;

  const commit = async () => {
    const trimmedContent = content.trim();
    if (!trimmedContent || tooLong || saving || offline) return;
    const finalTitle =
      title.trim() || inferQuickMemoryMeta(trimmedContent).title;
    setSaving(true);
    const saved = await onSave({
      ...(mem.id ? { id: mem.id } : {}),
      title: finalTitle,
      content: trimmedContent,
      category,
      topicId: topicId === "all" ? null : topicId,
      pinned,
    });
    if (saved) clear();
    setSaving(false);
  };

  return (
    <fieldset disabled={saving} className="flex min-w-0 flex-col gap-2.5 rounded-xl bg-surface p-4 ring-1 ring-border">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          autoFocus
          value={title}
          onChange={(e) => update({ ...draft, title: e.target.value })}
          placeholder="记忆标题（可留空自动生成）"
          className="h-8 min-w-[180px] flex-1 bg-background text-sm font-medium"
        />
        <NativeSelect
          size="sm"
          value={category}
          onChange={(e) => update({ ...draft, category: e.target.value as MemoryCategory })}
          className="w-[112px] bg-background text-xs"
        >
          {CATEGORY_OPTIONS.map((opt) => (
            <NativeSelectOption key={opt.value} value={opt.value}>
              {opt.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {topics.some((t) => t.id !== "all") && (
          <NativeSelect
            size="sm"
            value={topicId}
            onChange={(e) => update({ ...draft, topicId: e.target.value })}
            className="w-[132px] bg-background text-xs"
          >
            <NativeSelectOption value="all">通用（全空间）</NativeSelectOption>
            {topics
              .filter((t) => t.id !== "all")
              .map((t) => (
                <NativeSelectOption key={t.id} value={t.id}>
                  {t.name}
                </NativeSelectOption>
              ))}
          </NativeSelect>
        )}
      </div>

      <Textarea
        rows={3}
        value={content}
        onChange={(e) => update({ ...draft, content: e.target.value })}
        placeholder="输入要让 Lila 长期牢记的事实、决策、联系人或规则…"
        className="rounded-lg bg-background text-sm leading-relaxed"
      />

      {tooLong && <p role="alert" className="text-xs text-destructive-foreground">标题最多 120 字，正文最多 4,000 字。请精简后保存。</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <Switch
            checked={pinned}
            onCheckedChange={(checked) => update({ ...draft, pinned: checked })}
            aria-label="置顶优先"
          />
          <span>置顶优先</span>
        </label>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 rounded-lg px-2.5 text-xs"
            onClick={() => {
              clear();
              onCancel();
            }}
          >
            取消
          </Button>
          <Button
            size="sm"
            disabled={saving || offline || tooLong || !content.trim()}
            className="h-7 rounded-lg px-3 text-xs"
            onClick={() => void commit()}
          >
            {saving ? "保存中…" : isNew ? "创建" : "保存"}
          </Button>
        </div>
      </div>
    </fieldset>
  );
}

export function MemoriesView() {
  const space = useActiveSpace();
  const memorySearch = useWorkspaceStore((s) => s.memorySearch);
  const editingMemoryId = useWorkspaceStore((s) => s.editingMemoryId);
  const draftMemory = useWorkspaceStore((s) => s.draftMemory);
  const setMemorySearch = useWorkspaceStore((s) => s.setMemorySearch);
  const setEditingMemoryId = useWorkspaceStore((s) => s.setEditingMemoryId);
  const addMemory = useWorkspaceStore((s) => s.addMemory);
  const cancelDraftMemory = useWorkspaceStore((s) => s.cancelDraftMemory);
  const upsertMemory = useWorkspaceStore((s) => s.upsertMemory);
  const togglePinMemory = useWorkspaceStore((s) => s.togglePinMemory);
  const deleteMemory = useWorkspaceStore((s) => s.deleteMemory);
  const openSourceMessage = useWorkspaceStore((s) => s.openSourceMessage);

  const offline = useWorkspaceStore(isDesktopOffline);
  const draftKey = "memory-draft:" + space.id;
  const [quickInput, setQuickInput, clearQuick] = useDraft(draftKey, "");
  const quickRef = useRef<HTMLInputElement>(null);
  const [quickError, setQuickError] = useState("");
  const [limits, setLimits] = useState<Record<string, number>>({});
  const excess = quickInput.trim().length - MEMORY_LIMITS.content;
  const [recentId, setRecentId] = useState<string | null>(null);
  const recent = recentId ? space.memories.find((m) => m.id === recentId) : null;
  const [quickSaving, setQuickSaving] = useState(false);
  const [topicFilter, setTopicFilter] = useSessionValue<string>("memory-topic:" + space.id, "all");
  const hasDraft = !draftMemory && !!loadPreference("memory-editor:" + space.id + ":new", null);
  const unfinished = useMemo(() => {
    const keys = new Set<string>();
    try {
      const prefix = `lila:memory-editor:${space.id}:`;
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(prefix) && key.endsWith(":v1") && localStorage.getItem(key) !== "null")
          keys.add(key.slice(prefix.length, -3));
      }
    } catch {
      /* The editor warns on failed local saves. */
    }
    return keys;
  }, [space.id, editingMemoryId]);
  const [onlyAiReview, setOnlyAiReview] = useState(false);
  const [confirmingAllAi, setConfirmingAllAi] = useState(false);
  const [summariesOpen, setSummariesOpen] = useState(false);
  const [confirmDeleteMem, setConfirmDeleteMem] = useState<SpaceMemory | null>(null);

  const topicNameById = new Map(space.topics.map((t) => [t.id, t.name]));
  const aiMemories = space.memories.filter((m) => m.updatedBy === "ai");

  const query = memorySearch.trim().toLowerCase();
  const filtered = space.memories.filter((m) => {
    if (editingMemoryId === m.id) return true;
    if (onlyAiReview && m.updatedBy !== "ai") return false;
    const matchesTopic = topicFilter === "all" || m.topic === topicFilter;
    if (!matchesTopic) return false;
    if (!query) return true;
    return (
      m.title.toLowerCase().includes(query) ||
      m.content.toLowerCase().includes(query) ||
      m.catLabel.toLowerCase().includes(query)
    );
  });

  // Group: Pinned on top, remaining grouped by category
  const grouped = useMemo(() => {
    const pinned = filtered.filter((m) => m.pinned);
    const unpinned = filtered.filter((m) => !m.pinned);
    const sections: Array<{ key: string; label: string; items: SpaceMemory[] }> = [];
    if (pinned.length > 0) {
      sections.push({ key: "pinned", label: "置顶优先", items: pinned });
    }
    for (const opt of CATEGORY_OPTIONS) {
      const items = unpinned.filter((m) => (m.category ?? "fact") === opt.value);
      if (items.length > 0) {
        sections.push({ key: opt.value, label: opt.label, items });
      }
    }
    const categorizedIds = new Set(sections.flatMap((s) => s.items.map((i) => i.id)));
    const leftovers = unpinned.filter((m) => !categorizedIds.has(m.id));
    if (leftovers.length > 0) {
      sections.push({ key: "other", label: "其他", items: leftovers });
    }
    return sections;
  }, [filtered]);

  const summaries = space.summaries ?? [];
  const summaryTotal = space.summaryCount ?? summaries.length;

  const submitQuickMemory = async () => {
    const trimmed = quickInput.trim();
    if (!trimmed || quickSaving || excess > 0 || offline) {
      quickRef.current?.focus();
      return;
    }
    const { title, category } = inferQuickMemoryMeta(trimmed);
    setQuickSaving(true);
    const savedId = await upsertMemory({
      title,
      content: trimmed,
      category,
      topicId: topicFilter === "all" ? null : topicFilter,
      pinned: false,
    }, { quick: true });
    setQuickSaving(false);
    if (savedId) clearQuick();
    if (quickRef.current?.value !== quickInput) return;
    if (savedId) {
      setRecentId(savedId);
      setQuickError("");
    } else {
      setQuickError("未保存，请检查连接后重试。");
      quickRef.current.focus();
    }
  };

  const confirmAiMemory = async (mem: SpaceMemory) => {
    await upsertMemory({
      id: mem.id,
      title: mem.title,
      content: mem.content,
      category: mem.category ?? "fact",
      topicId: mem.topic === "all" ? null : mem.topic,
      pinned: mem.pinned,
    });
  };

  const confirmAllAiMemories = async () => {
    if (confirmingAllAi || offline || aiMemories.length === 0) return;
    setConfirmingAllAi(true);
    try {
      for (const mem of aiMemories) {
        await upsertMemory(
          {
            id: mem.id,
            title: mem.title,
            content: mem.content,
            category: mem.category ?? "fact",
            topicId: mem.topic === "all" ? null : mem.topic,
            pinned: mem.pinned,
          },
          { quick: true },
        );
      }
      setOnlyAiReview(false);
    } finally {
      setConfirmingAllAi(false);
    }
  };

  const renderMemoryCard = (mem: SpaceMemory) => {
    const isEditing = editingMemoryId === mem.id;
    if (isEditing) {
      return (
        <MemoryEditorCard
          key={mem.id}
          mem={mem}
          topics={space.topics}
          onSave={upsertMemory}
          onCancel={() => setEditingMemoryId(null)}
        />
      );
    }

    const topicLabel =
      mem.topic && mem.topic !== "all"
        ? topicNameById.get(mem.topic)
        : null;
    const dateLabel = mem.updatedAt
      ? shortDateFormat.format(new Date(mem.updatedAt))
      : null;

    return (
      <div
        key={mem.id}
        className="flex flex-col gap-2 rounded-xl bg-surface px-4 py-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 flex-1 basis-60 flex-wrap items-center gap-1.5 wrap-anywhere">
            <span className="text-sm font-semibold text-foreground">
              {mem.title}
            </span>
            {unfinished.has(mem.id) && <Badge variant="secondary">有未保存的编辑</Badge>}
            <Badge
              variant="secondary"
              className={cn(
                "h-5 rounded-md px-2 text-xs font-medium",
                mem.tone === "info"
                  ? "bg-info/10 text-info-foreground"
                  : "bg-background text-muted-foreground ring-1 ring-border",
              )}
            >
              {mem.catLabel}
            </Badge>
            {topicLabel && (
              <Badge
                variant="secondary"
                title={topicLabel}
                className="max-w-full h-auto whitespace-normal wrap-anywhere text-xs"
              >
                {topicLabel}
              </Badge>
            )}
            {mem.updatedBy === "ai" && (
              <Badge
                variant="secondary"
                className="h-5 rounded-md bg-warning/15 px-2 text-xs font-medium text-warning-foreground"
              >
                AI 新提炼
              </Badge>
            )}
          </span>

          <span className="flex shrink-0 items-center gap-0.5">
            {mem.updatedBy === "ai" && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 rounded-md px-2 text-xs text-success-foreground hover:bg-success/10 hover:text-success-foreground"
                title="确认这条 AI 提炼的记忆准确无误"
                onClick={() => void confirmAiMemory(mem)}
              >
                <CheckIcon className="size-3.5" />
                <span>确认</span>
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 rounded-md text-muted-foreground hover:text-foreground"
              title="编辑记忆"
              aria-label={`编辑记忆 ${mem.title}`}
              onClick={() => setEditingMemoryId(mem.id)}
            >
              <PencilIcon className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className={cn(
                "size-7 rounded-md",
                mem.pinned
                  ? "text-info-foreground hover:text-info-foreground"
                  : "text-muted-foreground",
              )}
              title={mem.pinned ? "取消置顶" : "置顶"}
              aria-label={mem.pinned ? "取消置顶" : "置顶"}
              onClick={() => togglePinMemory(mem.id)}
            >
              <PinIcon className="size-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 rounded-md text-muted-foreground hover:text-destructive-foreground"
              title="删除记忆"
              aria-label={`删除记忆 ${mem.title}`}
              onClick={() => setConfirmDeleteMem(mem)}
            >
              <Trash2Icon className="size-3.5" />
            </Button>
          </span>
        </div>

        <p
          onDoubleClick={() => setEditingMemoryId(mem.id)}
          title="可直接划选复制，双击或点击右上角铅笔按钮编辑"
          className="min-w-0 select-text wrap-anywhere whitespace-pre-wrap text-left text-sm leading-relaxed text-muted-foreground"
        >
          {mem.content}
        </p>

        {(mem.sourceMessageId || dateLabel) && (
          <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-muted-foreground/75">
            {mem.sourceMessageId ? (
              <button
                type="button"
                onClick={() => void openSourceMessage(mem.sourceMessageId!)}
                className="inline-flex items-center gap-1 text-info-foreground hover:underline"
              >
                <MessageSquareIcon className="size-3" />
                <span>
                  {dateLabel ? `来自 ${dateLabel} 对话 · 查看原文` : "来自历史对话 · 查看原文"}
                </span>
              </button>
            ) : (
              <span>{dateLabel ? `更新于 ${dateLabel}` : ""}</span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <span className="text-base font-semibold tracking-tight">记忆</span>
        <div className="flex items-center gap-1.5">
          {summaryTotal > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setSummariesOpen(true)}
            >
              <ArchiveIcon className="size-3.5" />
              <span>历史归档 ({summaryTotal})</span>
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1 rounded-lg px-2.5 text-xs"
            onClick={() => addMemory(topicFilter)}
          >
            <PlusIcon className="size-3.5" />
            <span>{hasDraft ? "继续新建" : "新建"}</span>
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[760px] flex-col gap-5">
          {/* One-line quick capture */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuickMemory();
            }}
            className="flex items-center gap-2 rounded-xl bg-surface p-2 ring-1 ring-border focus-within:ring-2 focus-within:ring-ring/50"
          >
            <Input
              ref={quickRef}
              value={quickInput}
              aria-invalid={excess > 0}
              aria-describedby={excess > 0 || quickError || (offline && quickInput) ? "quick-memory-status" : undefined}
              onChange={(e) => {
                setRecentId(null);
                setQuickInput(e.target.value);
                setQuickError("");
              }}
              placeholder="记一条规则、偏好或联系人，Enter 保存…"
              className="h-8 flex-1 border-0 bg-transparent px-2 text-sm shadow-none focus-visible:ring-0"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!quickInput.trim() || quickSaving || offline || excess > 0}
              className="h-8 shrink-0 gap-1.5 rounded-lg px-3 text-xs"
            >
              <CornerDownLeftIcon className="size-3.5" />
              <span className="max-w-36 truncate">
                {quickSaving
                  ? "保存中…"
                  : topicFilter === "all"
                    ? "记住"
                    : "记到" + topicNameById.get(topicFilter)}
              </span>
            </Button>
          </form>

          {(quickError || excess > 0 || (offline && quickInput)) && (
            <p id="quick-memory-status" role="status" className="-mt-3 px-2 text-xs text-muted-foreground">
              {excess > 0 ? '超出 ' + excess + ' 字，请精简后重试。' : quickError || "已保留草稿，重新连接后可保存。"}
            </p>
          )}

          {recent && !quickInput && (
            <div className="-mt-3 flex flex-wrap items-center gap-2 px-2 text-xs text-muted-foreground" role="status">
              <span>已记为</span>
              <NativeSelect
                size="sm"
                aria-label="调整刚保存的记忆分类"
                value={recent.category}
                disabled={offline || quickSaving}
                onChange={async (e) => {
                  setQuickSaving(true);
                  await upsertMemory({
                    id: recent.id, title: recent.title, content: recent.content,
                    category: e.target.value as MemoryCategory,
                    topicId: recent.topic === "all" ? null : recent.topic, pinned: recent.pinned,
                  }, { quick: true });
                  setQuickSaving(false);
                }}
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <NativeSelectOption key={opt.value} value={opt.value}>{opt.label}</NativeSelectOption>
                ))}
              </NativeSelect>
              <span className="max-w-72 truncate">{recent.title}</span>
              <Button size="xs" variant="ghost" disabled={offline || quickSaving} onClick={() => deleteMemory(recent.id)}>
                撤销
              </Button>
            </div>
          )}

          {/* Lightweight confirmation banner for AI-extracted memories */}
          {aiMemories.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning/10 px-3.5 py-2.5 text-xs text-warning-foreground">
              <span className="flex items-center gap-2">
                <SparklesIcon className="size-3.5 shrink-0" />
                <span>
                  AI 新提炼 <strong>{aiMemories.length}</strong> 条记忆
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2.5 text-xs text-warning-foreground hover:bg-warning/15 hover:text-warning-foreground"
                  onClick={() => setOnlyAiReview((v) => !v)}
                >
                  {onlyAiReview ? "查看全部记忆" : "仅看 AI 新提炼"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={confirmingAllAi || offline}
                  className="h-7 gap-1 rounded-md px-2.5 text-xs"
                  onClick={() => void confirmAllAiMemories()}
                >
                  <CheckIcon className="size-3.5" />
                  <span>
                    {confirmingAllAi ? "确认中…" : `全部确认 (${aiMemories.length})`}
                  </span>
                </Button>
              </div>
            </div>
          )}

          {/* Search & Topic filters */}
          <div className="flex flex-col gap-2.5">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={memorySearch}
                onChange={(e) => { setLimits({}); setMemorySearch(e.target.value); }}
                placeholder="搜索记忆标题、分类或正文…"
                className="h-9 rounded-lg bg-surface pl-8 text-sm"
              />
            </div>

            {space.topics.some((t) => t.id !== "all") && (
              <div className="flex flex-wrap items-center gap-1.5">
                {space.topics.map((t) => {
                  const active = topicFilter === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTopicFilter(t.id)}
                      className={cn(
                        "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors",
                        active
                          ? "bg-accent font-medium text-accent-foreground"
                          : "bg-surface text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t.id !== "all" && <StatusDot tone={t.dot} />}
                      <span>{t.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Unsaved new memory draft editor (detailed mode) */}
          {draftMemory && !editingMemoryId && (
            <MemoryEditorCard
              isNew
              mem={{
                title: "",
                content: "",
                category: "rule",
                topic: draftMemory.topicId ?? "all",
                pinned: false,
              }}
              topics={space.topics}
              onSave={upsertMemory}
              onCancel={cancelDraftMemory}
            />
          )}

          {/* Grouped memory sections */}
          <div className="flex flex-col gap-5">
            {grouped.length === 0 && !draftMemory ? (
              <div className="rounded-xl bg-surface/60 py-10 text-center text-sm text-muted-foreground">
                {query || onlyAiReview || topicFilter !== "all" ? "没有符合条件的记忆，试试更换关键词或筛选条件。" : "暂无记忆，在上方输入一句话即可添加。"}
              </div>
            ) : (
              grouped.map((sec) => (
                <section key={sec.key} className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 px-1 text-xs font-semibold text-muted-foreground">
                    <span>{sec.label}</span>
                    <span className="tabular-nums text-muted-foreground/75">
                      {sec.items.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {sec.items.filter((mem, index) => index < (limits[sec.key] ?? 40) || mem.id === editingMemoryId).map(renderMemoryCard)}
                    {sec.items.length > (limits[sec.key] ?? 40) && (
                      <Button size="sm" variant="ghost" onClick={() =>
                        setLimits((prev) => ({ ...prev, [sec.key]: (prev[sec.key] ?? 40) + 40 }))
                      }>显示更多{sec.label}</Button>
                    )}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      </div>

      {/* L2 Rolling Summaries Drawer */}
      <Sheet open={summariesOpen} onOpenChange={setSummariesOpen}>
        <SheetContent
          side="right"
          className="w-full gap-0 bg-popover p-0 sm:max-w-[480px]"
        >
          <SheetHeader className="gap-1 px-5 py-4 shadow-[inset_0_-1px_0_var(--border)]">
            <SheetTitle className="text-base font-semibold">
              历史归档摘要
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              较早对话自动整理的阶段摘要
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
            {summaries.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                暂无可预览的归档摘要详情。
              </div>
            ) : (
              summaries.map((sum) => (
                <div
                  key={sum.id}
                  className="flex flex-col gap-2 rounded-xl bg-surface p-3.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                    <span>归档分段</span>
                    <span>{summaryDateFormat.format(new Date(sum.createdAt))}</span>
                  </div>
                  <p className="select-text whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                    {sum.summaryText}
                  </p>
                  {sum.keyDecisions.length > 0 && (
                    <div className="flex flex-col gap-1 border-t border-border pt-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        关键决策
                      </span>
                      <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                        {sum.keyDecisions.map((d, i) => (
                          <li key={i} className="select-text">
                            {d}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={confirmDeleteMem !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteMem(null);
        }}
        title="删除这条记忆？"
        description={
          confirmDeleteMem
            ? `删除「${confirmDeleteMem.title}」后，Lila 将不再在后续对话中自动引用它。`
            : ""
        }
        confirmLabel="确认删除"
        onConfirm={() => {
          if (confirmDeleteMem) deleteMemory(confirmDeleteMem.id);
        }}
      />
    </div>
  );
}
