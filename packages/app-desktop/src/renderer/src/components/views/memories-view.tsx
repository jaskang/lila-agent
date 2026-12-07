import { PinIcon, PlusIcon, XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function MemoriesView() {
  const space = useActiveSpace();
  const memorySearch = useWorkspaceStore((s) => s.memorySearch);
  const editingMemoryId = useWorkspaceStore((s) => s.editingMemoryId);
  const setMemorySearch = useWorkspaceStore((s) => s.setMemorySearch);
  const setEditingMemoryId = useWorkspaceStore((s) => s.setEditingMemoryId);
  const addMemory = useWorkspaceStore((s) => s.addMemory);
  const saveMemory = useWorkspaceStore((s) => s.saveMemory);
  const togglePinMemory = useWorkspaceStore((s) => s.togglePinMemory);
  const deleteMemory = useWorkspaceStore((s) => s.deleteMemory);

  const query = memorySearch.trim().toLowerCase();
  const filtered = space.memories.filter(
    (m) =>
      !query ||
      m.title.toLowerCase().includes(query) ||
      m.content.toLowerCase().includes(query) ||
      m.catLabel.toLowerCase().includes(query),
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            「{space.name}」空间记忆
          </span>
          <Badge variant="secondary" className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground">
            自动注入 · 点击可编辑
          </Badge>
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
          <Input
            value={memorySearch}
            onChange={(e) => setMemorySearch(e.target.value)}
            placeholder="搜索空间记忆标题、分类或正文…"
            className="h-8 rounded-lg bg-muted/60 text-[13px]"
          />

          <div className="flex flex-col gap-2.5">
            {filtered.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground/75">
                未找到匹配的空间记忆条目
              </div>
            ) : (
              filtered.map((mem) => {
                const isEditing = editingMemoryId === mem.id;
                return (
                  <div
                    key={mem.id}
                    className="flex flex-col gap-2 rounded-xl bg-muted/60 px-4 py-3"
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
                        {mem.pinned && (
                          <Badge
                            variant="secondary"
                            className="h-5 rounded-md bg-info/10 px-2 text-[11px] font-medium text-info-foreground"
                          >
                            置顶优先
                          </Badge>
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

                    {isEditing ? (
                      <Textarea
                        autoFocus
                        rows={3}
                        defaultValue={mem.content}
                        onBlur={(e) => saveMemory(mem.id, e.target.value)}
                        className="rounded-lg bg-background text-[13px] leading-relaxed"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingMemoryId(mem.id)}
                        title="点击直接编辑"
                        className="cursor-text text-left text-[13px] leading-relaxed text-muted-foreground transition-colors hover:text-foreground"
                      >
                        {mem.content}
                      </button>
                    )}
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
