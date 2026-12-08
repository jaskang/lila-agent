import type { BotExecutorKind } from "@lila/protocol";
import { useEffect, useState } from "react";
import { ClockIcon, PlayIcon, PlusIcon, SlidersHorizontalIcon, Trash2Icon, UsersIcon, XIcon } from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  useActiveSpace,
  useWorkspaceStore,
  type SpaceSettingsTab,
} from "@/store/workspace-store";

export function SpaceSettingsView() {
  const space = useActiveSpace();
  const tab = useWorkspaceStore((s) => s.spaceSettingsTab);
  const setTab = useWorkspaceStore((s) => s.setSpaceSettingsTab);
  const setView = useWorkspaceStore((s) => s.setView);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const removeBot = useWorkspaceStore((s) => s.removeBot);
  const updateBotExecutor = useWorkspaceStore((s) => s.updateBotExecutor);
  const executorStatuses = useWorkspaceStore((s) => s.executorStatuses);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const toggleSchedule = useWorkspaceStore((s) => s.toggleSchedule);
  const upsertSchedule = useWorkspaceStore((s) => s.upsertSchedule);
  const deleteSchedule = useWorkspaceStore((s) => s.deleteSchedule);
  const runScheduleNow = useWorkspaceStore((s) => s.runScheduleNow);
  const updateSpaceName = useWorkspaceStore((s) => s.updateSpaceName);
  const addTopic = useWorkspaceStore((s) => s.addTopic);
  const archiveTopic = useWorkspaceStore((s) => s.archiveTopic);

  const [nameDraft, setNameDraft] = useState(space.name);
  const [newTopic, setNewTopic] = useState("");
  const [newSchedName, setNewSchedName] = useState("");
  const [newSchedCron, setNewSchedCron] = useState("30 13 * * 1-5");

  useEffect(() => {
    setNameDraft(space.name);
  }, [space.id, space.name]);

  const tabs: {
    id: SpaceSettingsTab;
    label: string;
    icon: typeof UsersIcon;
    count: number;
  }[] = [
    { id: "team", label: "团队成员", icon: UsersIcon, count: space.bots.length },
    {
      id: "schedules",
      label: "定时汇报",
      icon: ClockIcon,
      count: space.schedules.filter((s) => s.enabled).length,
    },
    {
      id: "general",
      label: "概览与主题",
      icon: SlidersHorizontalIcon,
      count: Math.max(0, space.topics.length - 1),
    },
  ];

  const customTopics = space.topics.filter((t) => t.id !== "all");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-tight">
            「{space.name}」空间设置
          </span>
          <Badge variant="secondary" className="h-5 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground">
            仅作用于当前空间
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
            当前空间配置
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
                <span className="text-[11.5px] text-muted-foreground/75 tabular-nums">
                  {t.count}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="overflow-y-auto px-8 py-6">
          <div className="mx-auto flex max-w-[760px] flex-col gap-4">
            {tab === "team" && (
              <>
                <div className="flex items-end justify-between gap-4 pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                  <div>
                    <h2 className="text-base font-semibold tracking-tight">团队成员</h2>
                    <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                      每个空间默认配备 Lila 负责日常对话与调度，可按需增配专业成员在后台隔离执行任务。
                    </p>
                  </div>
                  <Button
                    size="xs"
                    className="h-[26px] gap-1 rounded-lg px-2.5 text-xs"
                    onClick={() => setActiveDialog("add-bot")}
                  >
                    <PlusIcon className="size-3.5" />
                    添加成员
                  </Button>
                </div>

                <div className="flex flex-col gap-2">
                  {space.bots.map((b) => {
                    const isLead = b.isLead ?? b.id.startsWith("lead");
                    return (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-3.5 rounded-xl bg-surface px-4 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar className="size-[30px]">
                            <AvatarFallback
                              className={cn(
                                "text-xs font-semibold",
                                isLead
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-background text-foreground",
                              )}
                            >
                              {b.avatar}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[13.5px] font-semibold text-foreground">
                                {b.name}
                              </span>
                              <Badge
                                variant="secondary"
                                className="h-5 rounded-md bg-background px-2 text-[11px] font-medium text-muted-foreground ring-1 ring-border"
                              >
                                {isLead ? "主助手 · 默认" : "专业成员"}
                              </Badge>
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {b.role}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5">
                          {!isLead && (
                            <NativeSelect
                              size="sm"
                              value={b.executorKind ?? "builtin"}
                              onChange={(e) =>
                                updateBotExecutor(
                                  b.id,
                                  e.target.value as BotExecutorKind,
                                )
                              }
                              aria-label={`选择 ${b.name} 执行引擎`}
                              className="w-[164px] bg-background text-xs"
                            >
                              <NativeSelectOption value="builtin">
                                内置通用推理
                              </NativeSelectOption>
                              <NativeSelectOption value="pi_coding">
                                pi-coding-agent (默认)
                              </NativeSelectOption>
                              <NativeSelectOption value="agy_acp">
                                agy acp (Antigravity)
                              </NativeSelectOption>
                              <NativeSelectOption value="codex_app_server">
                                codex app-server
                              </NativeSelectOption>
                            </NativeSelect>
                          )}
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <StatusDot tone={b.tone} />
                            {b.status}
                          </span>
                          {!isLead && (
                            <Button
                              variant="ghost"
                              size="xs"
                              className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                              onClick={() => removeBot(b.id)}
                            >
                              移除
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {executorStatuses.length > 0 && (
                  <div className="flex flex-col gap-2 rounded-xl bg-surface p-4">
                    <div className="text-xs font-semibold text-foreground">
                      本机代码执行引擎就绪状态
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {executorStatuses.map((st) => (
                        <div
                          key={st.kind}
                          className="flex flex-col gap-1 rounded-lg bg-background px-3 py-2 ring-1 ring-border"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-medium text-foreground">
                              {st.kind}
                            </span>
                            <StatusDot
                              tone={st.available ? "success" : "muted"}
                            />
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {st.available
                              ? st.version || "已就绪"
                              : st.reason || "未检测到本机 CLI"}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {tab === "schedules" && (
              <>
                <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                  <h2 className="text-base font-semibold tracking-tight">
                    定时汇报与穿透提醒
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    默认静默同步外部事件并按以下节奏在本空间推送结构化简报，避免消息打扰。
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  {space.schedules.length === 0 ? (
                    <div className="py-8 text-center text-xs text-muted-foreground/75">
                      当前空间暂未配置定时汇报
                    </div>
                  ) : (
                    space.schedules.map((sc) => (
                      <div
                        key={sc.id}
                        className="flex items-center justify-between gap-4 rounded-xl bg-surface px-4 py-3"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[13.5px] font-semibold text-foreground">
                              {sc.name}
                            </span>
                            <Badge
                              variant="secondary"
                              className="h-5 rounded-md bg-background px-2 text-[11px] font-medium text-muted-foreground ring-1 ring-border"
                            >
                              {sc.cron}
                            </Badge>
                          </div>
                          <p className="mt-1 text-[12.5px] text-muted-foreground">
                            {sc.desc}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Button
                            variant="outline"
                            size="xs"
                            className="h-6 gap-1 rounded-md px-2 text-[11px]"
                            onClick={() => void runScheduleNow(sc.id)}
                          >
                            <PlayIcon className="size-3" />
                            <span>立即运行</span>
                          </Button>
                          <Switch
                            checked={sc.enabled}
                            onCheckedChange={() => toggleSchedule(sc.id)}
                            aria-label={`开关 ${sc.name}`}
                          />
                          {coreStatus === "connected" && (
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`删除 ${sc.name}`}
                              className="size-6 rounded-md text-muted-foreground hover:text-destructive-foreground"
                              onClick={() => deleteSchedule(sc.id)}
                            >
                              <Trash2Icon className="size-3" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {coreStatus === "connected" && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface p-3.5">
                    <Input
                      value={newSchedName}
                      onChange={(e) => setNewSchedName(e.target.value)}
                      placeholder="定时汇报名称（如 午间简报）"
                      className="h-8 min-w-[180px] flex-1 rounded-lg bg-background text-xs"
                    />
                    <Input
                      value={newSchedCron}
                      onChange={(e) => setNewSchedCron(e.target.value)}
                      placeholder="Cron 表达式（如 30 13 * * 1-5）"
                      className="h-8 w-[170px] rounded-lg bg-background font-mono text-xs"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!newSchedName.trim() || !newSchedCron.trim()}
                      className="h-8 rounded-lg px-3 text-xs"
                      onClick={async () => {
                        const ok = await upsertSchedule({
                          name: newSchedName.trim(),
                          cronExpr: newSchedCron.trim(),
                        });
                        if (ok) setNewSchedName("");
                      }}
                    >
                      + 新增定时汇报
                    </Button>
                  </div>
                )}
              </>
            )}

            {tab === "general" && (
              <>
                <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                  <h2 className="text-base font-semibold tracking-tight">
                    空间概览与主题分类
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    当单个空间承接多个耦合项目时，可用主题对简报、待办和记忆进行轻量归类。
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 rounded-xl bg-surface p-4">
                  <div className="text-xs font-medium text-muted-foreground">
                    空间名称
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      className="h-8 flex-1 rounded-lg bg-background text-[13px]"
                    />
                    <Button
                      size="sm"
                      className="h-8 rounded-lg px-3 text-xs"
                      onClick={() => updateSpaceName(nameDraft)}
                    >
                      保存名称
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {space.description}
                  </p>
                </div>

                <div className="flex flex-col gap-2.5 rounded-xl bg-surface p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-foreground">
                      空间内主题
                    </span>
                    <span className="text-[11.5px] text-muted-foreground/75">
                      用于页眉筛选下拉框与早报分组
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {customTopics.map((t) => (
                      <Badge
                        key={t.id}
                        variant="secondary"
                        className="h-6 gap-1.5 rounded-md bg-background pr-1.5 pl-2.5 text-xs font-medium text-muted-foreground ring-1 ring-border"
                      >
                        <StatusDot tone={t.dot} />
                        <span>{t.name}</span>
                        {customTopics.length > 1 && (
                          <button
                            type="button"
                            aria-label={`归档主题 ${t.name}`}
                            onClick={() => archiveTopic(t.id)}
                            className="inline-flex size-4 items-center justify-center rounded-sm text-muted-foreground/75 transition-colors hover:bg-muted hover:text-foreground"
                          >
                            <XIcon className="size-3" />
                          </button>
                        )}
                      </Badge>
                    ))}
                  </div>

                  <div className="flex gap-2 pt-0.5">
                    <Input
                      value={newTopic}
                      onChange={(e) => setNewTopic(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && newTopic.trim()) {
                          e.preventDefault();
                          addTopic(newTopic);
                          setNewTopic("");
                        }
                      }}
                      placeholder="新增主题名，例如：Q1 性能优化…"
                      className="h-8 flex-1 rounded-lg bg-background text-[13px]"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-8 rounded-lg px-3 text-xs"
                      onClick={() => {
                        addTopic(newTopic);
                        setNewTopic("");
                      }}
                    >
                      + 添加主题
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
