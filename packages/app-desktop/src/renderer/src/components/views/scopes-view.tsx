import { ChannelGlyph } from "@/components/icons/brand-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function ScopesView() {
  const space = useActiveSpace();
  const toggleScope = useWorkspaceStore((s) => s.toggleScope);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_color-mix(in_oklch,var(--border)_75%,transparent)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            「{space.name}」数据源
          </span>
          <Badge variant="secondary" className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground">
            仅同步进当前空间
          </Badge>
        </div>
        <Button
          variant="outline"
          size="xs"
          className="h-[26px] rounded-lg px-2.5 text-xs"
          onClick={() => openAppSettings("accounts")}
        >
          管理全局账号授权
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[760px] flex-col gap-4">
          <p className="text-[12.5px] text-muted-foreground">
            外部账号在「应用设置 → 连接账号」全局授权一次，在此按需开关哪些具体范围同步进入「
            {space.name}」空间。
          </p>

          <div className="flex flex-col gap-2">
            {space.scopes.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                暂未绑定数据源，请先在应用设置中授权外部账号后勾选
              </div>
            ) : (
              space.scopes.map((sc) => (
                <div
                  key={sc.id}
                  className="flex items-center justify-between gap-3.5 rounded-[10px] bg-card-inset px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-md bg-background text-foreground dark:bg-white/10">
                      <ChannelGlyph icon={sc.icon} />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-medium text-foreground">
                        {sc.name}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {sc.detail}
                      </div>
                    </div>
                  </div>
                  <Switch
                    checked={sc.enabled}
                    onCheckedChange={() => toggleScope(sc.id)}
                    aria-label={`开关 ${sc.name}`}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
