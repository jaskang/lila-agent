import type { MemoryCategory } from "@lila/protocol";
import { ArchiveIcon, PinIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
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

function MemoryEditorCard({
  mem,
  topics,
  onSave,
  onCancel,
}: {
  mem: SpaceMemory;
  topics: Array<{ id: string; name: string }>;
  onSave: (patch: {
    id: string;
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
      id: mem.id,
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
          placeholder="记忆标题"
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
        placeholder="输入要让总管长期牢记的事实、决策、联系人或规则…"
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
          {saving ? "保存中…" : "保存并立即生效"}
        </Button>
      </div>
    </div>
  );
}

export function MemoriesView() {
  const space = useActiveSpace();
  const memorySearch = useWorkspaceStore((s) => s.memorySearch);
  const editingMemoryId = useWorkspaceStore((s) => s.editingMemoryId);
  const setMemorySearch = useWorkspaceStore((s) => s.setMemorySearch);
  const setEditingMemoryId = useWorkspaceStore((s) => s.setEditingMemoryId);
  const addMemory = useWorkspaceStore((s) => s.addMemory);
  const upsertMemory = useWorkspaceStore((s) => s.upsertMemory);
  const togglePinMemory = useWorkspaceStore((s) => s.togglePinMemory);
  const deleteMemory = useWorkspaceStore((s) => s.deleteMemory);

  const [topicFilter, setTopicFilter] = useState<string>("all");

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
            L3 自动注入 · 点击可编辑
          </Badge>
          {(space.summaryCount ?? 0) > 0 && (
            <Badge
              variant="secondary"
              className="h-5 gap-1 rounded-md bg-info/10 px-2 text-[11px] font-medium text-info-foreground"
            >
              <ArchiveIcon className="size-3" />
              <span>已归档 {space.summaryCount} 段摘要</span>
            </Badge>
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

          <div className="flex flex-col gap-2.5">
            {filtered.length === 0 ? (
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
                          className={cn(
                            "size-6 rounded-md",
                            mem.pinned
                              ? "text-info-foreground hover:text-info-foreground"
                              : "text-muted-foreground",
                          )}
                          title={mem.pinned ? "取消置顶" : "置顶"}
                          onClick={() => togglePinMemory(mem.id)}
                        >
                          <PinIcon className="size-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          className="size-6 rounded-md text-muted-foreground hover:text-foreground"
                          title="删除"
                          onClick={() => deleteMemory(mem.id)}
                        >
                          <XIcon className="size-3" />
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
    </div>
  );
}
