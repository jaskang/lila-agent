import { LayersIcon, PlugIcon, SlidersHorizontalIcon } from "lucide-react";
import { ChannelGlyph, StatusDot } from "@/components/icons/brand-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  useWorkspaceStore,
  type AppSettingsTab,
} from "@/store/workspace-store";

export function AppSettingsView() {
  const tab = useWorkspaceStore((s) => s.appSettingsTab);
  const dark = useWorkspaceStore((s) => s.dark);
  const connectors = useWorkspaceStore((s) => s.connectors);
  const modelProfiles = useWorkspaceStore((s) => s.modelProfiles);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const setTab = useWorkspaceStore((s) => s.setAppSettingsTab);
  const setView = useWorkspaceStore((s) => s.setView);
  const setDark = useWorkspaceStore((s) => s.setDark);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);

  const tabs: {
    id: AppSettingsTab;
    label: string;
    icon: typeof PlugIcon;
    meta: string | number;
  }[] = [
    {
      id: "accounts",
      label: "连接账号",
      icon: PlugIcon,
      meta: connectors.filter((c) => c.tone !== "muted").length,
    },
    { id: "models", label: "模型与路由", icon: LayersIcon, meta: "DeepSeek" },
    {
      id: "appearance",
      label: "外观与通用",
      icon: SlidersHorizontalIcon,
      meta: dark ? "深色" : "浅色",
    },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            应用设置
          </span>
          <Badge variant="secondary" className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground">
            全局生效
          </Badge>
        </div>
        <Button
          variant="secondary"
          size="xs"
          className="h-[26px] rounded-lg px-2.5 text-xs"
          onClick={() => setView("chat")}
        >
          返回对话
        </Button>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[196px_minmax(0,1fr)]">
        <nav className="flex flex-col gap-0.5 px-2.5 py-3.5 shadow-[inset_-1px_0_0_var(--border)]">
          <div className="px-2.5 pt-0.5 pb-1.5 text-[11px] font-medium text-muted-foreground/75">
            全局应用配置
          </div>
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors",
                  active
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </span>
                <span className="text-[11.5px] text-muted-foreground/75">
                  {t.meta}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="overflow-y-auto px-8 py-6">
          <div className="mx-auto flex max-w-[760px] flex-col gap-4">
            {tab === "accounts" && (
              <>
                <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                  <h2 className="text-base font-semibold tracking-tight">
                    外部连接账号（全局授权）
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    账号只需在此全局授权一次（凭据加密存系统钥匙串），再到各空间「数据源」按需勾选范围。
                  </p>
                </div>

                <div className="grid grid-cols-[repeat(auto-fill,minmax(248px,1fr))] gap-3">
                  {connectors.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-col justify-between gap-3.5 rounded-xl bg-surface p-4"
                    >
                      <div className="flex flex-col gap-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-md bg-background text-foreground ring-1 ring-border">
                              <ChannelGlyph icon={c.icon} />
                            </span>
                            <div>
                              <div className="text-[13.5px] font-semibold text-foreground">
                                {c.name}
                              </div>
                              <div className="text-[11.5px] text-muted-foreground">
                                {c.mode}
                              </div>
                            </div>
                          </div>
                          <Badge
                            variant="secondary"
                            className={cn(
                              "h-5 rounded-md px-2 text-[11px] font-medium",
                              c.tone === "success"
                                ? "bg-success/10 text-success-foreground"
                                : c.tone === "info"
                                  ? "bg-info/10 text-info-foreground"
                                  : "bg-background text-muted-foreground ring-1 ring-border",
                            )}
                          >
                            {c.statusLabel}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {c.scopes}
                        </p>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-[11.5px] text-muted-foreground/75">
                          钥匙串加密
                        </span>
                        {c.id === "whatsapp" ? (
                          <Button
                            size="xs"
                            className="h-[26px] rounded-lg px-2.5 text-xs"
                            onClick={() => setActiveDialog("qr")}
                          >
                            扫码重连
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="xs"
                            className="h-[26px] rounded-lg px-2.5 text-xs"
                            onClick={() => setView("scopes")}
                          >
                            按空间分配范围
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === "models" && (
              <>
                <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                  <h2 className="text-base font-semibold tracking-tight">
                    模型与路由
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    基于 Vercel AI SDK 多厂商中立路由：国内优先 DeepSeek 与兼容网关，随时可切换海外模型。
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  {modelProfiles.map((p) => (
                    <div
                      key={p.label}
                      className="flex items-center justify-between gap-3.5 rounded-xl bg-surface px-4 py-3"
                    >
                      <div>
                        <div className="text-[13.5px] font-medium text-foreground">
                          {p.label}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {p.desc}
                        </div>
                      </div>
                      <Badge
                        variant="secondary"
                        className="h-5 rounded-md bg-background px-2 text-[11px] font-medium text-muted-foreground ring-1 ring-border"
                      >
                        {p.model}
                      </Badge>
                    </div>
                  ))}
                </div>
              </>
            )}

            {tab === "appearance" && (
              <>
                <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                  <h2 className="text-base font-semibold tracking-tight">
                    外观、主题与常驻 Core
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    严格基于 shadcn/ui 标准主题与已批准语义扩展色（对齐 DESIGN.md），本地单机 SQLite + FTS5 持久化。
                  </p>
                </div>

                <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-foreground">
                        外观主题
                      </div>
                      <div className="text-[12.5px] text-muted-foreground">
                        shadcn/ui 标准浅色 / 深色双模式主题
                      </div>
                    </div>
                    <div className="inline-flex items-center gap-1 rounded-lg bg-background p-0.5 ring-1 ring-border">
                      <button
                        type="button"
                        onClick={() => setDark(false)}
                        className={cn(
                          "h-[26px] rounded-md px-3 text-xs font-medium transition-colors",
                          !dark
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        浅色
                      </button>
                      <button
                        type="button"
                        onClick={() => setDark(true)}
                        className={cn(
                          "h-[26px] rounded-md px-3 text-xs font-medium transition-colors",
                          dark
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        深色
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 rounded-xl bg-surface px-4 py-3">
                  <div>
                    <div className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
                      <StatusDot
                        tone={coreStatus === "connected" ? "success" : "info"}
                      />
                      本地常驻 Core 进程
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      <span className="select-text font-mono">ws://127.0.0.1:47890</span> · 关闭桌面窗口后继续保活 WhatsApp 与定时汇报
                    </div>
                  </div>
                  <Badge
                    variant="secondary"
                    className={cn(
                      "h-5 rounded-md px-2 text-[11px] font-medium",
                      coreStatus === "connected"
                        ? "bg-success/10 text-success-foreground"
                        : "bg-info/10 text-info-foreground",
                    )}
                  >
                    {coreStatus === "connected" ? "已连接" : "预览模式"}
                  </Badge>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
