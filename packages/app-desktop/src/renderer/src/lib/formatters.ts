import type { BotExecutorKind, TaskStatus } from "@lila/protocol";
import type { Tone } from "@/store/workspace-store";

const WEEKDAY_LABELS: Record<string, string> = {
  "0": "周日",
  "1": "周一",
  "2": "周二",
  "3": "周三",
  "4": "周四",
  "5": "周五",
  "6": "周六",
  "7": "周日",
};

export function formatCronHuman(cronExpr: string): string {
  const trimmed = cronExpr.trim();
  if (!trimmed) return "";
  if (/^\d{2}:\d{2}$/.test(trimmed) || !trimmed.includes(" ")) {
    return trimmed;
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) return trimmed;
  const [min, hour, dom, month, dow] = parts;
  if (!/^\d{1,2}$/.test(min!) || !/^\d{1,2}$/.test(hour!)) {
    return trimmed;
  }
  const timeStr = `${hour!.padStart(2, "0")}:${min!.padStart(2, "0")}`;
  if (dom === "*" && month === "*") {
    if (dow === "*") return `每天 ${timeStr}`;
    if (dow === "1-5") return `每周一至周五 ${timeStr}`;
    if (dow === "0,6" || dow === "6,0") return `每周六、周日 ${timeStr}`;
    if (dow && WEEKDAY_LABELS[dow]) return `每${WEEKDAY_LABELS[dow]} ${timeStr}`;
  }
  return trimmed;
}

const NEXT_RUN_WEEKDAY = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function getLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "本地时区";
  } catch {
    return "本地时区";
  }
}

export function formatNextRunTime(
  nextRunAt: string | null | undefined,
  timezone?: string,
  now = new Date(),
): string {
  if (!nextRunAt) return "";
  const date = new Date(nextRunAt);
  if (Number.isNaN(date.getTime())) return "";
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const timeStr = `${hh}:${mm}`;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfTarget - startOfToday) / 86_400_000);

  let dayLabel: string;
  if (diffDays === 0) {
    dayLabel = "今天";
  } else if (diffDays === 1) {
    dayLabel = "明天";
  } else if (diffDays > 1 && diffDays < 7) {
    dayLabel = NEXT_RUN_WEEKDAY[date.getDay()] ?? "";
  } else {
    dayLabel = `${date.getMonth() + 1}月${date.getDate()}日（${NEXT_RUN_WEEKDAY[date.getDay()]}）`;
  }

  const tzSuffix = timezone ? ` · ${timezone}` : "";
  return `下次 ${dayLabel} ${timeStr}${tzSuffix}`;
}

export function computePresetNextRun(
  freq: Exclude<ScheduleFrequency, "custom">,
  time: string,
  weekday = "1",
  now = new Date(),
): Date {
  const [hour, minute] = parseTime(time);
  const targetDow = Number.parseInt(weekday, 10) % 7;

  const candidate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    hour,
    minute,
    0,
    0,
  );
  if (candidate.getTime() <= now.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  for (let i = 0; i < 8; i++) {
    const dow = candidate.getDay();
    if (freq === "daily") return candidate;
    if (freq === "weekdays" && dow >= 1 && dow <= 5) return candidate;
    if (freq === "weekly" && dow === targetDow) return candidate;
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate;
}

export type ScheduleFrequency = "weekdays" | "daily" | "weekly" | "custom";

export function schedulePreset(cron: string) {
  const match = /^([0-5]?\d)\s+([01]?\d|2[0-3])\s+\*\s+\*\s+(\*|1-5|[0-6])$/.exec(cron.trim());
  const day = match?.[3];
  const freq: ScheduleFrequency = !day
    ? "custom"
    : day === "*"
      ? "daily"
      : day === "1-5"
        ? "weekdays"
        : "weekly";
  return {
    freq,
    time: match ? `${match[2]!.padStart(2, "0")}:${match[1]!.padStart(2, "0")}` : "13:30",
    weekday: freq === "weekly" ? day! : "1",
    cron,
  };
}

function parseTime(time: string) {
  const [h, m] = time.split(":").map(Number);
  return [
    Number.isInteger(h) && h! >= 0 && h! < 24 ? h! : 9,
    Number.isInteger(m) && m! >= 0 && m! < 60 ? m! : 30,
  ] as const;
}

export function buildCronFromPreset(
  freq: Exclude<ScheduleFrequency, "custom">,
  time: string,
  weekday = "1",
): string {
  const [safeHour, safeMin] = parseTime(time);
  if (freq === "daily") return `${safeMin} ${safeHour} * * *`;
  if (freq === "weekly") return `${safeMin} ${safeHour} * * ${weekday}`;
  return `${safeMin} ${safeHour} * * 1-5`;
}

export const TASK_STATUS_META: Record<
  TaskStatus,
  { label: string; tone: Tone }
> = {
  queued: { label: "排队中", tone: "info" },
  running: { label: "执行中", tone: "info" },
  waiting_user: { label: "等待拍板", tone: "warning" },
  completed: { label: "已完成", tone: "success" },
  failed: { label: "执行失败", tone: "destructive" },
  cancelled: { label: "已取消", tone: "muted" },
  interrupted: { label: "已中断", tone: "warning" },
};

export const EXECUTOR_DISPLAY_NAMES: Record<
  BotExecutorKind,
  { label: string; shortLabel: string; description: string }
> = {
  builtin: {
    label: "Lila 内置模型",
    shortLabel: "内置模型",
    description: "由 Lila 通过已接入的模型服务商直接驱动，适合对话、分析、协调与轻任务。",
  },
  pi_coding: {
    label: "Lila 内置编码（兜底）",
    shortLabel: "内置编码",
    description: "零外部 CLI 依赖，使用模型服务商在本地沙箱读改代码与跑测试，适合轻量改动。",
  },
  agy_acp: {
    label: "Antigravity (agy)",
    shortLabel: "Antigravity",
    description: "调用本机已登录的 Antigravity CLI 执行复杂编码任务，并自动挂载空间只读记忆与动态。",
  },
  codex_app_server: {
    label: "Codex CLI",
    shortLabel: "Codex",
    description: "调用本机已登录的 Codex CLI 执行复杂代码修改、重构与测试验证。",
  },
};

export function isExternalAgentExecutor(kind?: BotExecutorKind): boolean {
  return kind === "agy_acp" || kind === "codex_app_server";
}

export function formatRelativeTime(iso: string | undefined | null, nowMs = Date.now()): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 30) return "刚刚";
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  return `${Math.floor(diffHour / 24)} 天前`;
}

export function formatElapsedDuration(iso: string | undefined | null, nowMs = Date.now()): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const totalSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
