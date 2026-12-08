import { FolderPlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ChannelGlyph } from "@/components/icons/brand-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function ScopesView() {
  const space = useActiveSpace();
  const toggleScope = useWorkspaceStore((s) => s.toggleScope);
  const removeScope = useWorkspaceStore((s) => s.removeScope);
  const bindLocalWorkspace = useWorkspaceStore((s) => s.bindLocalWorkspace);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);

  const [manualPath, setManualPath] = useState("");
  const [binding, setBinding] = useState(false);

  const handlePickDirectory = async () => {
    const picked = await window.lila?.pickDirectory?.();
    if (picked) {
      setBinding(true);
      await bindLocalWorkspace(picked);
      setBinding(false);
    }
  };

  const handleBindManual = async () => {
    if (!manualPath.trim()) return;
    setBinding(true);
    await bindLocalWorkspace(manualPath.trim());
    setManualPath("");
    setBinding(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            「{space.name}」数据源与本地工作区
          </span>
          <Badge
            variant="secondary"
            className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground"
          >
            仅作用于当前空间
          </Badge>
        </div>
        <div className="flex items-center gap-1.5">
          {Boolean(window.lila?.pickDirectory) && (
            <Button
              size="xs"
              disabled={binding}
              className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
              onClick={() => void handlePickDirectory()}
            >
              <FolderPlusIcon className="size-3.5" />
              <span>选择本地目录</span>
            </Button>
          )}
          <Button
            variant="outline"
            size="xs"
            className="h-[26px] rounded-lg px-2.5 text-xs"
            onClick={() => openAppSettings("accounts")}
          >
            管理全局账号授权
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[760px] flex-col gap-4">
          <p className="text-[12.5px] text-muted-foreground">
            为「{space.name}」空间绑定本地代码仓库目录（供工程师 Bot 在 OS 沙箱内排查与修改），或按需开关外部数据源同步范围。
          </p>

          <div className="flex items-center gap-2 rounded-xl bg-surface p-3">
            <Input
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && manualPath.trim()) {
                  e.preventDefault();
                  void handleBindManual();
                }
              }}
              placeholder="输入本地目录绝对路径（如 /Users/you/code/my-app）…"
              className="h-8 flex-1 rounded-lg bg-background font-mono text-xs"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={binding || !manualPath.trim()}
              className="h-8 shrink-0 rounded-lg px-3 text-xs"
              onClick={() => void handleBindManual()}
            >
              绑定路径
            </Button>
          </div>

          <div className="flex flex-col gap-2">
            {space.scopes.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground/75">
                暂未绑定本地工作区或外部数据源。绑定代码目录后，即可让总管派发工程师 Bot 异步排查与改代码。
              </div>
            ) : (
              space.scopes.map((sc) => (
                <div
                  key={sc.id}
                  className="flex items-center justify-between gap-3.5 rounded-xl bg-surface px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-md bg-background text-foreground ring-1 ring-border">
                      <ChannelGlyph icon={sc.icon} />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-medium text-foreground">
                        {sc.name}
                      </div>
                      <div className="truncate font-mono text-xs text-muted-foreground">
                        {sc.detail}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Switch
                      checked={sc.enabled}
                      onCheckedChange={() => toggleScope(sc.id)}
                      aria-label={`开关 ${sc.name}`}
                    />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`解绑 ${sc.name}`}
                      className="size-7 rounded-md text-muted-foreground hover:text-destructive-foreground"
                      onClick={() => removeScope(sc.id)}
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
