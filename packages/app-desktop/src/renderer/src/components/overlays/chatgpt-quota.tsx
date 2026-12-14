import type { ChatGptQuota, ChatGptQuotaWindow, ModelProviderView } from "@lila/protocol";
import { cn } from "cn";
import { format } from "date-fns";
import { ExternalLinkIcon, GaugeIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { coreClient } from "@/lib/core-client";
import { CHATGPT_USAGE, openModelLink } from "@/lib/model-presets";

const messages = {
  missing_cli: "未找到 Codex CLI。安装后用同一 ChatGPT 账号登录，即可查看共享额度。",
  login: "请在本机运行 codex login，用同一 ChatGPT 账号登录后刷新。",
  mismatch: "无法匹配账号。请确认本机 Codex 与 Lila 使用同一 ChatGPT 邮箱。",
  workspace: "无法确认是同一工作区。请在 ChatGPT 中查看用量。",
  unavailable: "暂时无法读取额度，请稍后刷新或在 ChatGPT 中查看。",
  empty: "Codex 暂未返回有效的额度周期，请稍后刷新。",
};

const QUOTA_CLIENT_CACHE_TTL_MS = 60_000;
const quotaCache = new Map<string, { data: ChatGptQuota; fetchedAt: number }>();

function getFreshCachedQuota(providerId: string): ChatGptQuota | undefined {
  const entry = quotaCache.get(providerId);
  if (!entry) return undefined;
  if (entry.data.status !== "ok") return undefined;
  const now = Date.now();
  if (now - entry.fetchedAt > QUOTA_CLIENT_CACHE_TTL_MS) return undefined;
  const resetPassed = entry.data.windows.some(
    (w) => w.resetsAt !== undefined && now >= w.resetsAt,
  );
  if (resetPassed) return undefined;
  return entry.data;
}

function useQuota(providerId: string, activeChat = false) {
  const [data, setData] = useState<ChatGptQuota | undefined>(
    () => quotaCache.get(providerId)?.data,
  );
  const [loading, setLoading] = useState(() => !getFreshCachedQuota(providerId));
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const cached = quotaCache.get(providerId)?.data;
    setData(cached);
    let active = true;
    let pending = false;
    let timer: number;
    let eventTimer: number;
    const scheduleNext = (result: ChatGptQuota) => {
      const reset =
        result.status === "ok"
          ? Math.min(...result.windows.map((w) => w.resetsAt ?? Infinity))
          : Infinity;
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => {
          if (Date.now() >= reset) {
            quotaCache.delete(providerId);
          }
          void read(false);
        },
        Math.min(
          result.status === "ok" ? 60000 : 180000,
          Math.max(1000, reset - Date.now() + 500),
        ),
      );
    };
    const read = async (force = false) => {
      if (!active || pending || document.hidden) return;
      if (!force) {
        const fresh = getFreshCachedQuota(providerId);
        if (fresh) {
          setData(fresh);
          setLoading(false);
          scheduleNext(fresh);
          return;
        }
      }
      pending = true;
      setLoading(true);
      const result = await coreClient
        .request<ChatGptQuota>({
          type: "model.chatgpt.quota",
          providerId,
          ...(force ? { force: true } : {}),
        })
        .catch(() => ({ status: "unavailable" }) as const);
      if (!active) return;
      pending = false;
      if (result.status === "ok" || !quotaCache.has(providerId)) {
        quotaCache.set(providerId, { data: result, fetchedAt: Date.now() });
        setData(result);
      }
      setLoading(false);
      scheduleNext(result);
    };
    const unsubscribe = coreClient.onEvent((event) => {
      if (
        event.type !== "model.chatgpt.quota.changed" &&
        !(activeChat && (event.type === "message.completed" || event.type === "message.failed"))
      )
        return;
      quotaCache.delete(providerId);
      window.clearTimeout(eventTimer);
      eventTimer = window.setTimeout(() => void read(true), 1500);
    });
    const onVisibility = () => {
      if (!document.hidden) void read(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    void read(revision > 0);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(timer);
      window.clearTimeout(eventTimer);
    };
  }, [providerId, revision, activeChat]);
  return { data, loading, refresh: () => setRevision((n) => n + 1) };
}

function period(minutes: number) {
  if (minutes === 10080) return "每周";
  if (minutes % 1440 === 0) return minutes / 1440 + " 天";
  if (minutes % 60 === 0) return minutes / 60 + " 小时";
  return minutes + " 分钟";
}

function QuotaMeter({ value }: { value: ChatGptQuotaWindow }) {
  const { minutes, remainingPercent, resetsAt } = value;
  const label = period(minutes);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span
          className={cn(
            "font-medium tabular-nums",
            remainingPercent <= 5
              ? "text-destructive"
              : remainingPercent <= 20 && "text-warning-foreground",
          )}
        >
          剩余 {remainingPercent}%
        </span>
      </div>
      <Progress
        aria-label={label + "剩余额度"}
        value={remainingPercent}
        className={cn(
          remainingPercent <= 5
            ? "**:data-[slot=progress-indicator]:bg-destructive"
            : remainingPercent <= 20 && "**:data-[slot=progress-indicator]:bg-warning",
        )}
      />
      {resetsAt && (
        <span className="text-muted-foreground tabular-nums">
          {format(resetsAt, "M 月 d 日 HH:mm")} 重置
        </span>
      )}
    </div>
  );
}

const planNames: Record<string, string> = {
  plus: "Plus",
  pro: "Pro",
  go: "Go",
  free: "Free",
  business: "Business",
  enterprise: "Enterprise",
};

function QuotaDetails({ quota }: { quota: ReturnType<typeof useQuota> }) {
  const { data, loading, refresh } = quota;
  const plan =
    data?.status === "ok" && Object.hasOwn(planNames, data.plan) ? planNames[data.plan] : undefined;
  return (
    <div className="flex w-full flex-col gap-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-auto font-medium">{plan && plan + " · "}Codex 共享额度</span>
        {data?.status === "ok" && (
          <span className="text-muted-foreground">{format(data.updatedAt, "HH:mm")} 更新</span>
        )}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          title="刷新额度"
          aria-label="刷新额度"
          disabled={loading}
          onClick={refresh}
        >
          {loading ? <Spinner /> : <RefreshCwIcon />}
        </Button>
        <Button type="button" variant="link" size="xs" onClick={() => openModelLink(CHATGPT_USAGE)}>
          管理用量 <ExternalLinkIcon data-icon="inline-end" />
        </Button>
      </div>
      {!data ? (
        <Skeleton className="h-10 w-full" />
      ) : data.status === "ok" ? (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-x-8 gap-y-3">
            {data.windows.map((w, i) => (
              <QuotaMeter key={i} value={w} />
            ))}
          </div>
          <span className="text-muted-foreground">Lila 的应用上限可在「管理用量」中单独查看。</span>
        </>
      ) : (
        <p role="status" className="text-muted-foreground">
          {messages[data.status]}
        </p>
      )}
    </div>
  );
}

export function ChatGptQuotaPanel({ providerId }: { providerId: string }) {
  return <QuotaDetails quota={useQuota(providerId)} />;
}

export function ChatGptQuotaButton({ provider }: { provider: ModelProviderView }) {
  const quota = useQuota(provider.id, true);
  const data = quota.data;
  const summary =
    data?.status === "ok"
      ? data.windows.map((w) => period(w.minutes) + "剩余 " + w.remainingPercent + "%").join(" · ")
      : "套餐额度";
  return (
    <Popover>
      <PopoverTrigger
        render={<Button type="button" size="sm" variant="ghost" title={provider.name} />}
      >
        <GaugeIcon data-icon="inline-start" />
        {summary}
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-88 max-w-[calc(100vw-2rem)] p-4">
        <PopoverTitle className="truncate" title={provider.name}>
          {provider.name}
        </PopoverTitle>
        <QuotaDetails quota={quota} />
      </PopoverContent>
    </Popover>
  );
}
