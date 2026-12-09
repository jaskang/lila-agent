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
    if (dow === "1-5") return `工作日 ${timeStr}`;
    if (dow === "0,6" || dow === "6,0") return `周末 ${timeStr}`;
    if (dow && WEEKDAY_LABELS[dow]) return `每${WEEKDAY_LABELS[dow]} ${timeStr}`;
  }
  return trimmed;
}

export type ScheduleFrequency = "weekdays" | "daily" | "weekly" | "custom";

export function buildCronFromPreset(
  freq: Exclude<ScheduleFrequency, "custom">,
  time: string,
  weekday = "1",
): string {
  const [hRaw = "09", mRaw = "30"] = time.split(":");
  const hour = Number.parseInt(hRaw, 10);
  const minute = Number.parseInt(mRaw, 10);
  const safeHour = Number.isFinite(hour) ? Math.min(23, Math.max(0, hour)) : 9;
  const safeMin = Number.isFinite(minute) ? Math.min(59, Math.max(0, minute)) : 30;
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
  { label: string; shortLabel: string }
> = {
  builtin: { label: "内置通用推理", shortLabel: "内置推理" },
  pi_coding: { label: "内置沙箱工程师（推荐）", shortLabel: "内置沙箱工程师" },
  agy_acp: { label: "Antigravity CLI（本机）", shortLabel: "Antigravity CLI" },
  codex_app_server: { label: "Codex CLI（本机）", shortLabel: "Codex CLI" },
};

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
