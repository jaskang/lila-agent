import type { MemoryCategory } from "@lila/protocol";
import { ArchiveIcon, PencilIcon, PinIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  useActiveSpace,
  useWorkspaceStore,
  type SpaceMemory,
} from "@/store/workspace-store";

const CATEGORY_OPTIONS: Array<{ value: MemoryCategory; label: string }> = [
  { value: "decision", label: "关键决策" },
  { value: "rule", label: "规则" },
  { value: "fact", label: "事实" },
  { value: "contact", label: "联系人" },
  { value: "preference", label: "偏好" },
];

const summaryDateFormat = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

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
  }) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(mem.title);
  const [content, setContent] = useState(mem.content);
  const [category, setCategory] = useState<MemoryCategory>(
    mem.category ?? "rule",
  );
  const [topicId, setTopicId] = useState<string>(mem.topic || "all");
  const [saving, setSaving] = useState(false);

  const commit = async () => {
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    await onSave({
      ...(mem.id ? { id: mem.id } : {}),
      title: title.trim(),
      content: content.trim(),
      category,
      topicId: topicId === "all" ? null : topicId,
      pinned: mem.pinned,
    });
    setSaving(false);
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-surface p-4 ring-1 ring-border">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="记忆标题，例如：陈总沟通偏好"
          className="h-7 min-w-[180px] flex-1 bg-background text-[13px] font-medium"
        />
        <NativeSelect
          size="sm"
          value={category}
          onChange={(e) => setCategory(e.target.value as MemoryCategory)}
          className="w-[108px] bg-background"
        >
          {CATEGORY_OPTIONS.map((opt) => (
            <NativeSelectOption key={opt.value} value={opt.value}>
              {opt.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect
          size="sm"
          value={topicId}
          onChange={(e) => setTopicId(e.target.value)}
          className="w-[124px] bg-background"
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
      </div>

      <Textarea
        rows={3}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="输入要让 Lila 长期牢记的事实、决策、联系人或规则…"
        className="rounded-lg bg-background text-[13px] leading-relaxed"
      />

      <div className="flex items-center justify-end gap-2">
        <Button
          size="xs"
          variant="ghost"
          className="h-7 rounded-lg px-2.5 text-xs"
          onClick={onCancel}
        >
          取消
        </Button>
        <Button
          size="xs"
          disabled={saving || !title.trim() || !content.trim()}
          className="h-7 rounded-lg px-3 text-xs"
          onClick={() => void commit()}
        >
          {saving ? "保存中…" : isNew ? "创建并生效" : "保存并立即生效"}
        </Button>
      </div>
    </div>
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

  const [topicFilter, setTopicFilter] = useState<string>("all");
  const [summariesOpen, setSummariesOpen] = useState(false);
  const [confirmDeleteMem, setConfirmDeleteMem] = useState<SpaceMemory | null>(null);

  const topicNameById = new Map(space.topics.map((t) => [t.id, t.name]));
  const query = memorySearch.trim().toLowerCase();
  const filtered = space.memories.filter((m) => {
    const matchesTopic = topicFilter === "all" || m.topic === topicFilter;
    if (!matchesTopic) return false;
    if (!query) return true;
    return (
      m.title.toLowerCase().includes(query) ||
      m.content.toLowerCase().includes(query) ||
      m.catLabel.toLowerCase().includes(query)
    );
  });

  const summaries = space.summaries ?? [];
  const summaryTotal = space.summaryCount ?? summaries.length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            「{space.name}」空间记忆
          </span>
          <Badge
            variant="secondary"
            className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground"
          >
            Lila 会长期记住 · 随时可改
          </Badge>
          {summaryTotal > 0 && (
            <button
              type="button"
              onClick={() => setSummariesOpen(true)}
              className="inline-flex h-5 items-center gap-1 rounded-md bg-info/10 px-2 text-[11px] font-medium text-info-foreground transition-colors hover:bg-info/15"
            >
              <ArchiveIcon className="size-3" />
              <span>早期对话摘要 ({summaryTotal})</span>
            </button>
          )}
        </div>
        <Button
          size="xs"
          className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
          onClick={addMemory}
        >
          <PlusIcon className="size-3.5" />
          新增记忆
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[760px] flex-col gap-4">
          <div className="flex flex-col gap-2.5">
            <Input
              value={memorySearch}
              onChange={(e) => setMemorySearch(e.target.value)}
              placeholder="搜索空间记忆标题、分类或正文…"
              className="h-8 rounded-lg bg-surface text-[13px]"
            />

            {space.topics.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {space.topics.map((t) => {
                  const active = topicFilter === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTopicFilter(t.id)}
                      className={cn(
                        "inline-flex h-6 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors",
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

          {/* Unsaved new memory draft editor (cancelling writes nothing to DB) */}
          {draftMemory && (
            <MemoryEditorCard
              isNew
              mem={{
                title: "",
                content: "",
                category: "rule",
                topic: draftMemory.topicId ?? "all",
                pinned: true,
              }}
              topics={space.topics}
              onSave={upsertMemory}
              onCancel={cancelDraftMemory}
            />
          )}

          <div className="flex flex-col gap-2.5">
            {filtered.length === 0 && !draftMemory ? (
              <div className="py-10 text-center text-xs text-muted-foreground/75">
                暂无匹配的空间记忆条目。对话中交代的关键决策会自动沉淀，也可点击右上角手动新增。
              </div>
            ) : (
              filtered.map((mem) => {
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

                return (
                  <div
                    key={mem.id}
                    className="flex flex-col gap-2 rounded-xl bg-surface px-4 py-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13.5px] font-semibold text-foreground">
                          {mem.title}
                        </span>
                        <Badge
                          variant="secondary"
                          className={cn(
                            "h-5 rounded-md px-2 text-[11px] font-medium",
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
                            className="h-5 rounded-md bg-background px-2 text-[11px] font-medium text-muted-foreground ring-1 ring-border"
                          >
                            {topicLabel}
                          </Badge>
                        )}
                        {mem.pinned && (
                          <Badge
                            variant="secondary"
                            className="h-5 rounded-md bg-info/10 px-2 text-[11px] font-medium text-info-foreground"
                          >
                            置顶优先
                          </Badge>
                        )}
                        {mem.updatedBy === "ai" && (
                          <span className="text-[11px] text-muted-foreground/75">
                            AI 提炼
                          </span>
                        )}
                      </span>

                      <span className="flex items-center gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className="size-6 rounded-md text-muted-foreground hover:text-foreground"
                          title="编辑记忆"
                          aria-label={`编辑记忆 ${mem.title}`}
                          onClick={() => setEditingMemoryId(mem.id)}
                        >
                          <PencilIcon className="size-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className={cn(
                            "size-6 rounded-md",
                            mem.pinned
                              ? "text-info-foreground hover:text-info-foreground"
                              : "text-muted-foreground",
                          )}
                          title={mem.pinned ? "取消置顶" : "置顶"}
                          aria-label={mem.pinned ? "取消置顶" : "置顶"}
                          onClick={() => togglePinMemory(mem.id)}
                        >
                          <PinIcon className="size-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className="size-6 rounded-md text-muted-foreground hover:text-destructive-foreground"
                          title="删除记忆"
                          aria-label={`删除记忆 ${mem.title}`}
                          onClick={() => setConfirmDeleteMem(mem)}
                        >
                          <Trash2Icon className="size-3" />
                        </Button>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setEditingMemoryId(mem.id)}
                      title="点击编辑标题、分类、主题或正文"
                      className="cursor-text whitespace-pre-wrap text-left text-[13px] leading-relaxed text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {mem.content}
                    </button>
                  </div>
                );
              })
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
            <SheetTitle className="text-sm font-semibold">
              早期对话摘要
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              随着对话变长，Lila 会自动把较早的聊天整理成摘要，既不拖慢速度，也不会忘记关键决策。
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
                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                    <span>归档分段</span>
                    <span>{summaryDateFormat.format(new Date(sum.createdAt))}</span>
                  </div>
                  <p className="select-text whitespace-pre-wrap text-[13px] leading-relaxed text-foreground">
                    {sum.summaryText}
                  </p>
                  {sum.keyDecisions.length > 0 && (
                    <div className="flex flex-col gap-1 border-t border-border pt-2">
                      <span className="text-[11px] font-medium text-muted-foreground">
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
        title="删除这条空间记忆？"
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
