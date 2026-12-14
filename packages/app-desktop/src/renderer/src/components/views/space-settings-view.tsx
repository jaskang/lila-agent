import { NAME_LIMITS } from "@lila/protocol";
import { useDraft } from "@/hooks/use-draft";
import { isDesktopOffline } from "@/store/workspace-store";
import { useEffect, useState, useRef } from "react";
import {
  ArchiveIcon,
  ArrowUpRightIcon,
  ClockIcon,
  CpuIcon,
  PlayIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
  Trash2Icon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import {
  BotConfigDialog,
  describeBotDriver,
} from "@/components/overlays/bot-driver-config";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  buildCronFromPreset,
  schedulePreset,
  computePresetNextRun,
  formatCronHuman,
  formatNextRunTime,
  getLocalTimezone,
  isExternalAgentExecutor,
  type ScheduleFrequency,
} from "@/lib/formatters";
import { cn } from "@/lib/utils";
import {
  type SpaceBot,
  type SpaceSchedule,
  useActiveSpace,
  useWorkspaceStore,
  type SpaceSettingsTab,
} from "@/store/workspace-store";

export function SpaceSettingsView() {
  const space = useActiveSpace();
  const spacesCount = useWorkspaceStore((s) => s.spaces.length);
  const tab = useWorkspaceStore((s) => s.spaceSettingsTab);
  const setTab = useWorkspaceStore((s) => s.setSpaceSettingsTab);
  const setView = useWorkspaceStore((s) => s.setView);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const removeBot = useWorkspaceStore((s) => s.removeBot);
  const updateBotExecutor = useWorkspaceStore((s) => s.updateBotExecutor);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const modelSettings = useWorkspaceStore((s) => s.modelSettings);
  const executorStatuses = useWorkspaceStore((s) => s.executorStatuses);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const toggleSchedule = useWorkspaceStore((s) => s.toggleSchedule);
  const upsertSchedule = useWorkspaceStore((s) => s.upsertSchedule);
  const deleteSchedule = useWorkspaceStore((s) => s.deleteSchedule);
  const runScheduleNow = useWorkspaceStore((s) => s.runScheduleNow);
  const updateSpaceName = useWorkspaceStore((s) => s.updateSpaceName);
  const updateSpaceDescription = useWorkspaceStore((s) => s.updateSpaceDescription);
  const archiveSpace = useWorkspaceStore((s) => s.archiveSpace);
  const addTopic = useWorkspaceStore((s) => s.addTopic);
  const archiveTopic = useWorkspaceStore((s) => s.archiveTopic);

  const [nameDraft, setNameDraft] = useState(space.name);
  const [descDraft, setDescDraft] = useState(space.description);
  const offline = useWorkspaceStore(isDesktopOffline);
  const [newTopic, setNewTopic, clearTopic] = useDraft("topic:" + space.id, "");
  const [addingTopic, setAddingTopic] = useState(false);
  const invalidTopic = newTopic.trim().length > NAME_LIMITS.topic;
  const submitTopic = async () => {
    if (offline || invalidTopic || !newTopic.trim() || addingTopic) return;
    setAddingTopic(true);
    try {
      if (await addTopic(newTopic)) clearTopic();
    } finally {
      setAddingTopic(false);
    }
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = space.schedules.find((sc) => sc.id === editingId);
  const [schedule, updateSchedule, clearSchedule] = useDraft(
    "schedule:" + space.id + ":" + (editingId ?? "new"),
    {
      name: editing?.name ?? "",
      ...schedulePreset(editing?.cron ?? "30 13 * * 1-5"),
    },
  );
  const {
    name: newSchedName,
    freq: schedFreq,
    time: schedTime,
    weekday: schedWeekday,
    cron: customCron,
  } = schedule;
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const invalidName = newSchedName.trim().length > NAME_LIMITS.schedule;
  const invalidCron = schedFreq === "custom" && customCron.trim().length > NAME_LIMITS.cron;
  const editForm = useRef<HTMLInputElement>(null);

  const [confirmRemoveBot, setConfirmRemoveBot] = useState<SpaceBot | null>(null);
  const [configuringBot, setConfiguringBot] = useState<SpaceBot | null>(null);
  const [confirmDeleteSched, setConfirmDeleteSched] = useState<SpaceSchedule | null>(null);
  const [confirmArchiveTopic, setConfirmArchiveTopic] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [confirmArchiveSpace, setConfirmArchiveSpace] = useState(false);

  useEffect(() => {
    setNameDraft(space.name);
    setDescDraft(space.description);
  }, [space.id, space.name, space.description]);

  const effectiveCron =
    schedFreq === "custom"
      ? customCron.trim()
      : buildCronFromPreset(schedFreq, schedTime, schedWeekday);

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
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 px-5 shadow-[inset_0_-1px_0_var(--border)]">
        <span className="text-base font-semibold tracking-tight">空间设置</span>
        <Button
          variant="secondary"
          size="xs"
          className="h-[26px] rounded-lg px-2.5 text-xs"
          onClick={() => setView("chat")}
        >
          返回对话
        </Button>
      </div>

      {/* Horizontal Sub-Navigation Tabs (no nested double sidebar) */}
      <div className="flex shrink-0 items-center gap-1 px-5 py-2 shadow-[inset_0_-1px_0_var(--border)]">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-sm transition-colors",
                active
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:bg-muted/55 hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              <span>{t.label}</span>
              <span className="text-xs text-muted-foreground/75 tabular-nums">
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[760px] flex-col gap-4">
          {tab === "team" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                <div>
                  <h2 className="text-base font-semibold tracking-tight">团队成员</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    每个成员可独立选择「模型服务商」或委派给本机「外部 Agent」驱动。
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => openAppSettings("models")}
                  >
                    <span>模型与 Agent</span>
                    <ArrowUpRightIcon className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 gap-1 rounded-lg px-2.5 text-xs"
                    onClick={() => setActiveDialog("add-bot")}
                  >
                    <PlusIcon className="size-3.5" />
                    添加成员
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                {space.bots.map((b) => {
                  const isLead = b.isLead ?? b.id.startsWith("lead");
                  const driver = describeBotDriver(b, modelSettings);
                  const unavailable =
                    !isLead &&
                    isExternalAgentExecutor(b.executorKind) &&
                    executorStatuses.find((st) => st.kind === b.executorKind && !st.available);
                  return (
                    <div
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-3.5 rounded-xl bg-surface px-4 py-3"
                    >
                      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                        <Avatar className="size-8 shrink-0">
                          <AvatarFallback
                            className={cn(
                              "text-xs font-semibold",
                              isLead
                                ? "bg-primary text-primary-foreground"
                                : "bg-background text-foreground ring-1 ring-border",
                            )}
                          >
                            {b.avatar}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-foreground">
                              {b.name}
                            </span>
                            <Badge
                              variant="secondary"
                              className="h-5 rounded-md bg-background px-2 text-xs font-medium text-muted-foreground ring-1 ring-border"
                            >
                              {isLead ? "总管 · 默认" : "专业成员"}
                            </Badge>
                            <Badge
                              variant="secondary"
                              className={cn(
                                "h-5 gap-1 rounded-md px-2 text-xs font-medium",
                                driver.mode === "external_agent"
                                  ? "bg-info/10 text-info-foreground"
                                  : "bg-background text-muted-foreground ring-1 ring-border",
                              )}
                            >
                              {driver.mode === "external_agent" ? (
                                <TerminalIcon className="size-3" />
                              ) : (
                                <CpuIcon className="size-3" />
                              )}
                              <span>{driver.badgeLabel}</span>
                            </Badge>
                          </div>
                          <div className="mt-0.5 truncate text-xs text-muted-foreground">
                            {driver.detailLabel}
                          </div>
                          {unavailable && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-warning-foreground">
                              <span>{unavailable.reason || "当前外部 Agent 本机未就绪"}</span>
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={offline}
                                onClick={() =>
                                  updateBotExecutor(
                                    b.id,
                                    b.roleKey === "engineer" ? "pi_coding" : "builtin",
                                    null,
                                  )
                                }
                              >
                                切回模型驱动
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                          <StatusDot tone={b.tone} />
                          {b.status}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={offline}
                          className="h-7 rounded-lg px-2.5 text-xs"
                          onClick={() => setConfiguringBot(b)}
                        >
                          配置
                        </Button>
                        {!isLead && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive-foreground"
                            onClick={() => setConfirmRemoveBot(b)}
                          >
                            移除
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {tab === "schedules" && (
            <>
              <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                <h2 className="text-base font-semibold tracking-tight">定时汇报</h2>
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
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {sc.name}
                          </span>
                          <Badge
                            variant="secondary"
                            className="h-5 rounded-md bg-background px-2 text-xs font-medium text-muted-foreground ring-1 ring-border tabular-nums"
                          >
                            {formatCronHuman(sc.cron)}
                          </Badge>
                          {sc.enabled && sc.nextRunAt && (
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {formatNextRunTime(sc.nextRunAt, sc.timezone)}
                            </span>
                          )}
                          {!sc.enabled && (
                            <span className="text-xs text-muted-foreground/75">
                              已暂停
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {sc.desc}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          variant="outline"
                          size="xs"
                          className="h-6 gap-1 rounded-md px-2 text-xs"
                          disabled={!!runningId || offline}
                          onClick={async () => {
                            setRunningId(sc.id);
                            try {
                              await runScheduleNow(sc.id);
                            } finally {
                              setRunningId(null);
                            }
                          }}
                        >
                          <PlayIcon className="size-3" />
                          <span>{runningId === sc.id ? "运行中…" : "立即运行"}</span>
                        </Button>
                        {coreStatus === "connected" && (
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={savingSchedule}
                            onClick={() => {
                              setEditingId(sc.id);
                              requestAnimationFrame(() => editForm.current?.focus());
                            }}
                          >
                            编辑
                          </Button>
                        )}
                        <Switch
                          disabled={offline || savingSchedule}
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
                            onClick={() => setConfirmDeleteSched(sc)}
                          >
                            <Trash2Icon className="size-3" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {coreStatus !== "standalone" && (
                <fieldset
                  disabled={savingSchedule}
                  className="flex min-w-0 flex-col gap-2.5 rounded-xl bg-surface p-4"
                >
                  <div className="text-xs font-semibold text-foreground">
                    {editingId ? "编辑定时汇报" : "新增定时汇报"} · {space.name}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      ref={editForm}
                      aria-invalid={invalidName}
                      disabled={savingSchedule}
                      value={newSchedName}
                      onChange={(e) => updateSchedule({ ...schedule, name: e.target.value })}
                      placeholder="汇报名称（如：午间简报、周五复盘）"
                      className="h-8 min-w-[180px] flex-1 rounded-lg bg-background text-xs"
                    />
                    <NativeSelect
                      size="sm"
                      aria-label="汇报频率"
                      value={schedFreq}
                      onChange={(e) =>
                        updateSchedule({ ...schedule, freq: e.target.value as ScheduleFrequency })
                      }
                      className="w-[124px] bg-background text-xs"
                    >
                      <NativeSelectOption value="weekdays">每周一至周五</NativeSelectOption>
                      <NativeSelectOption value="daily">每天</NativeSelectOption>
                      <NativeSelectOption value="weekly">每周固定日</NativeSelectOption>
                      <NativeSelectOption value="custom">高级（Cron）</NativeSelectOption>
                    </NativeSelect>

                    {schedFreq === "weekly" && (
                      <NativeSelect
                        size="sm"
                        aria-label="星期"
                        value={schedWeekday}
                        onChange={(e) => updateSchedule({ ...schedule, weekday: e.target.value })}
                        className="w-[92px] bg-background text-xs"
                      >
                        <NativeSelectOption value="1">周一</NativeSelectOption>
                        <NativeSelectOption value="2">周二</NativeSelectOption>
                        <NativeSelectOption value="3">周三</NativeSelectOption>
                        <NativeSelectOption value="4">周四</NativeSelectOption>
                        <NativeSelectOption value="5">周五</NativeSelectOption>
                        <NativeSelectOption value="6">周六</NativeSelectOption>
                        <NativeSelectOption value="0">周日</NativeSelectOption>
                      </NativeSelect>
                    )}

                    {schedFreq === "custom" ? (
                      <Input
                        value={customCron}
                        onChange={(e) => updateSchedule({ ...schedule, cron: e.target.value })}
                        placeholder="如 30 13 * * 1-5"
                        className="h-8 w-[156px] rounded-lg bg-background font-mono text-xs"
                      />
                    ) : (
                      <Input
                        type="time"
                        value={schedTime}
                        onChange={(e) => updateSchedule({ ...schedule, time: e.target.value })}
                        aria-label="推送时间"
                        className="h-8 w-[148px] rounded-lg bg-background font-mono text-xs tabular-nums"
                      />
                    )}

                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={
                        savingSchedule ||
                        offline ||
                        !newSchedName.trim() ||
                        !effectiveCron ||
                        invalidName ||
                        invalidCron ||
                        (schedFreq !== "custom" && !schedTime) ||
                        (!!editingId && !editing)
                      }
                      className="h-8 rounded-lg px-3 text-xs"
                      onClick={async () => {
                        setSavingSchedule(true);
                        const ok = await upsertSchedule({
                          id: editingId ?? undefined,
                          timezone: getLocalTimezone(),
                          name: newSchedName.trim(),
                          cronExpr: effectiveCron,
                        });
                        setSavingSchedule(false);
                        if (ok) {
                          clearSchedule();
                          setEditingId(null);
                        }
                      }}
                    >
                      {savingSchedule ? "保存中…" : editingId ? "保存更改" : "+ 添加"}
                    </Button>
                    {editingId && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={savingSchedule}
                        onClick={() => {
                          clearSchedule();
                          setEditingId(null);
                        }}
                      >
                        取消编辑
                      </Button>
                    )}
                    {invalidName && <span role="alert">名称最多 {NAME_LIMITS.schedule} 字</span>}
                    {invalidCron && <span role="alert">表达式最多 {NAME_LIMITS.cron} 字</span>}
                  </div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {schedFreq === "custom" ? (
                      <>
                        当前计划：{formatCronHuman(effectiveCron)}
                        <span className="ml-2 font-mono text-muted-foreground/75">
                          ({effectiveCron})
                        </span>
                        <span className="ml-2 text-muted-foreground/75">
                          · {editing?.timezone ?? getLocalTimezone()}
                        </span>
                      </>
                    ) : (
                      <>
                        当前计划：{formatCronHuman(effectiveCron)} ·{" "}
                        {editing?.timezone && editing.timezone !== getLocalTimezone()
                          ? editing.timezone
                          : !schedTime
                            ? "请选择时间"
                            : formatNextRunTime(
                                computePresetNextRun(
                                  schedFreq,
                                  schedTime,
                                  schedWeekday,
                                ).toISOString(),
                                getLocalTimezone(),
                              )}
                      </>
                    )}
                  </div>
                </fieldset>
              )}
            </>
          )}

          {tab === "general" && (
            <>
              <div className="pb-3 shadow-[inset_0_-1px_0_var(--border)]">
                <h2 className="text-base font-semibold tracking-tight">
                  概览与主题
                </h2>
              </div>

              <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
                <div className="flex flex-col gap-1.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    空间名称
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      className="h-8 flex-1 rounded-lg bg-background text-sm"
                    />
                    <Button
                      size="sm"
                      disabled={!nameDraft.trim() || nameDraft.trim() === space.name}
                      className="h-8 rounded-lg px-3 text-xs"
                      onClick={() => updateSpaceName(nameDraft)}
                    >
                      保存名称
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    空间说明
                  </div>
                  <Textarea
                    rows={2}
                    value={descDraft}
                    onChange={(e) => setDescDraft(e.target.value)}
                    placeholder="例如：负责公司核心产品研发与客户交付跟进…"
                    className="rounded-lg bg-background text-sm"
                  />
                  {descDraft.trim() !== (space.description ?? "").trim() && (
                    <div className="flex justify-end">
                      <Button
                        size="xs"
                        variant="secondary"
                        className="h-7 rounded-lg px-2.5 text-xs"
                        onClick={() => updateSpaceDescription(descDraft)}
                      >
                        保存说明
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl bg-surface p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-foreground">
                    空间内主题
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
                          onClick={() => setConfirmArchiveTopic({ id: t.id, name: t.name })}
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
                    aria-invalid={invalidTopic}
                    disabled={addingTopic}
                    onChange={(e) => setNewTopic(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing && newTopic.trim()) {
                        e.preventDefault();
                        void submitTopic();
                      }
                    }}
                    placeholder="新增主题名，例如：Q1 性能优化…"
                    className="h-8 flex-1 rounded-lg bg-background text-sm"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={offline || addingTopic || invalidTopic || !newTopic.trim()}
                    className="h-8 rounded-lg px-3 text-xs"
                    onClick={() => void submitTopic()}
                  >
                    + 添加主题
                  </Button>
                  {invalidTopic && (
                    <span role="alert" className="text-xs text-destructive-foreground">
                      主题名最多 {NAME_LIMITS.topic} 字
                    </span>
                  )}
                </div>
              </div>

              {/* Space lifecycle: archive */}
              <div className="flex items-center justify-between gap-4 rounded-xl bg-surface p-4">
                <div>
                  <div className="text-sm font-semibold text-foreground">
                    归档当前空间
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    归档后从顶部标签栏隐藏，本地数据保留。
                  </p>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={spacesCount <= 1}
                  className="h-7 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs text-destructive-foreground hover:bg-destructive/10 hover:text-destructive-foreground"
                  onClick={() => setConfirmArchiveSpace(true)}
                >
                  <ArchiveIcon className="size-3.5" />
                  <span>归档空间</span>
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      <BotConfigDialog
        bot={configuringBot}
        onClose={() => setConfiguringBot(null)}
      />

      <ConfirmDialog
        open={confirmRemoveBot !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmRemoveBot(null);
        }}
        title="移出团队成员？"
        description={
          confirmRemoveBot
            ? `确定要将「${confirmRemoveBot.name}」移出「${space.name}」空间吗？`
            : ""
        }
        confirmLabel="确认移出"
        onConfirm={() => {
          if (confirmRemoveBot) removeBot(confirmRemoveBot.id);
        }}
      />

      <ConfirmDialog
        open={confirmDeleteSched !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteSched(null);
        }}
        title="删除定时汇报？"
        description={
          confirmDeleteSched
            ? `删除「${confirmDeleteSched.name}」后，系统将不再按该计划自动推送简报。`
            : ""
        }
        confirmLabel="确认删除"
        onConfirm={() => {
          if (confirmDeleteSched) deleteSchedule(confirmDeleteSched.id);
        }}
      />

      <ConfirmDialog
        open={confirmArchiveTopic !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmArchiveTopic(null);
        }}
        title={
          confirmArchiveTopic
            ? `归档「${confirmArchiveTopic.name}」主题？`
            : "归档主题？"
        }
        description="归档后该主题将不再出现在筛选列表中，已有历史消息与记忆会继续保留在空间内。"
        confirmLabel="确认归档"
        onConfirm={() => {
          if (confirmArchiveTopic) archiveTopic(confirmArchiveTopic.id);
        }}
      />

      <ConfirmDialog
        open={confirmArchiveSpace}
        onOpenChange={setConfirmArchiveSpace}
        title={`归档「${space.name}」空间？`}
        description="归档后该空间将从顶部标签栏移除并停止主动展示，至少需保留一个活跃空间。"
        confirmLabel="确认归档"
        onConfirm={() => {
          void archiveSpace(space.id);
        }}
      />
    </div>
  );
}
