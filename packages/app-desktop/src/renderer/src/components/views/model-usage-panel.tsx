import type {
  ModelProviderView,
  ModelSettingsSnapshot,
  ModelUsageRange,
  ModelUsageSummary,
  ProviderBalanceResult,
} from "@lila/protocol";
import { format } from "date-fns";
import {
  ActivityIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
  WalletIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { StatusDot } from "@/components/icons/brand-icons";
import { ChatGptQuotaPanel } from "@/components/overlays/chatgpt-quota";
import { profileNames } from "@/components/overlays/model-binding-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { coreClient } from "@/lib/core-client";
import {
  formatProviderDisplay,
  openModelLink,
  PROVIDER_USAGE_URLS,
} from "@/lib/model-presets";

const RANGE_OPTIONS: Array<{ value: ModelUsageRange; label: string }> = [
  { value: "today", label: "今日" },
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
];

const chartConfig = {
  inputTokens: {
    label: "输入 Token",
    color: "var(--chart-1)",
  },
  outputTokens: {
    label: "输出 Token",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig;

function formatTokenCount(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 1 : 2)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(value >= 100_000 ? 0 : 1)}K`;
  }
  return value.toLocaleString("zh-CN");
}

function formatLatency(ms: number): string {
  if (!ms) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms} ms`;
}

function formatCurrency(currency: string, amount: string): string {
  const normalized = currency.toUpperCase();
  const num = Number(amount);
  const formatted = Number.isFinite(num) ? num.toFixed(2) : amount;
  if (normalized === "CNY") return `¥${formatted}`;
  if (normalized === "USD") return `$${formatted}`;
  return `${normalized} ${formatted}`;
}

function formatChartDate(dateStr: string): string {
  const parts = dateStr.split("-");
  if (parts.length === 3) {
    return `${Number(parts[1])}/${Number(parts[2])}`;
  }
  return dateStr;
}

function supportsBalanceQuery(provider: ModelProviderView): boolean {
  if (provider.kind !== "deepseek") return false;
  const custom = provider.baseUrl?.trim();
  if (!custom) return true;
  try {
    return new URL(custom).origin === "https://api.deepseek.com";
  } catch {
    return false;
  }
}

const BALANCE_CACHE_TTL_MS = 60_000;
const USAGE_CACHE_TTL_MS = 30_000;
const balanceCache = new Map<string, { data: ProviderBalanceResult; fetchedAt: number }>();
const usageSummaryCache = new Map<ModelUsageRange, { data: ModelUsageSummary; fetchedAt: number }>();

function ApiProviderBalanceCard({ provider }: { provider: ModelProviderView }) {
  const display = formatProviderDisplay(provider);
  const canQueryBalance = supportsBalanceQuery(provider);
  const usageLink = PROVIDER_USAGE_URLS[provider.kind];
  const cachedEntry = balanceCache.get(provider.id);
  const [balance, setBalance] = useState<ProviderBalanceResult | undefined>(
    cachedEntry?.data,
  );
  const [loading, setLoading] = useState(
    canQueryBalance && (!cachedEntry || Date.now() - cachedEntry.fetchedAt > BALANCE_CACHE_TTL_MS),
  );

  const loadBalance = useCallback(
    async (force = false) => {
      if (!canQueryBalance) return;
      const existing = balanceCache.get(provider.id);
      if (
        !force &&
        existing &&
        existing.data.status === "ok" &&
        Date.now() - existing.fetchedAt <= BALANCE_CACHE_TTL_MS
      ) {
        setBalance(existing.data);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const res = await coreClient.request<ProviderBalanceResult>({
          type: "model.provider.balance",
          providerId: provider.id,
        });
        if (res.status === "ok" || !balanceCache.has(provider.id)) {
          balanceCache.set(provider.id, { data: res, fetchedAt: Date.now() });
          setBalance(res);
        }
      } catch {
        if (!balanceCache.has(provider.id)) {
          setBalance({ status: "unavailable", error: "暂时无法读取账户余额，请稍后刷新。" });
        }
      } finally {
        setLoading(false);
      }
    },
    [canQueryBalance, provider.id],
  );

  useEffect(() => {
    void loadBalance(false);
  }, [loadBalance]);

  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-surface px-4 py-3.5 ring-1 ring-border/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-foreground">{display.title}</span>
          <Badge variant="secondary" className="h-5 bg-background px-1.5 text-xs font-normal ring-1 ring-border">
            API 按量计费
          </Badge>
        </div>
        <div className="flex items-center gap-1">
          {balance?.status === "ok" && (
            <span className="mr-1 text-xs text-muted-foreground tabular-nums">
              {format(balance.updatedAt, "HH:mm")} 更新
            </span>
          )}
          {canQueryBalance && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              title="刷新余额"
              aria-label="刷新余额"
              disabled={loading}
              onClick={() => void loadBalance(true)}
            >
              {loading ? <Spinner /> : <RefreshCwIcon />}
            </Button>
          )}
          {usageLink && (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => openModelLink(usageLink.url)}
            >
              {usageLink.label}
              <ExternalLinkIcon data-icon="inline-end" />
            </Button>
          )}
        </div>
      </div>

      {canQueryBalance ? (
        loading && !balance ? (
          <Skeleton className="h-8 w-44" />
        ) : balance?.status === "ok" ? (
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-3">
              {balance.balances.length > 0 ? (
                balance.balances.map((item) => (
                  <div key={item.currency} className="flex items-baseline gap-2">
                    <span className="text-xl font-semibold tracking-tight text-foreground tabular-nums">
                      {formatCurrency(item.currency, item.totalBalance)}
                    </span>
                    {(item.toppedUpBalance || item.grantedBalance) && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {item.toppedUpBalance &&
                          `充值 ${formatCurrency(item.currency, item.toppedUpBalance)}`}
                        {item.toppedUpBalance && item.grantedBalance && " · "}
                        {item.grantedBalance &&
                          `赠送 ${formatCurrency(item.currency, item.grantedBalance)}`}
                      </span>
                    )}
                  </div>
                ))
              ) : (
                <span className="text-sm text-muted-foreground">暂无可用余额条目</span>
              )}
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <StatusDot tone={balance.isAvailable ? "success" : "warning"} />
              <span>{balance.isAvailable ? "余额可用" : "余额不足"}</span>
            </span>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {balance?.error || "暂时无法读取账户余额，请稍后刷新或前往控制台查看。"}
          </p>
        )
      ) : (
        <p className="text-xs text-muted-foreground">
          {display.subtitle} · 该服务商未提供余额查询接口，本机调用 Token 已自动计入下方统计。
        </p>
      )}
    </div>
  );
}

function ChatGptQuotaCard({ provider }: { provider: ModelProviderView }) {
  const display = formatProviderDisplay(provider);
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-surface px-4 py-3.5 ring-1 ring-border/70">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-foreground">{display.title}</span>
          <span className="truncate text-xs text-muted-foreground">{display.subtitle}</span>
        </div>
        <Badge variant="secondary" className="h-5 bg-background px-1.5 text-xs font-normal ring-1 ring-border">
          订阅套餐
        </Badge>
      </div>
      <ChatGptQuotaPanel providerId={provider.id} />
    </div>
  );
}

export function ModelUsagePanel({
  settings,
  onOpenModels,
}: {
  settings: ModelSettingsSnapshot;
  onOpenModels: () => void;
}) {
  const [range, setRange] = useState<ModelUsageRange>("7d");
  const [summary, setSummary] = useState<ModelUsageSummary | undefined>(
    () => usageSummaryCache.get("7d")?.data,
  );
  const [loading, setLoading] = useState(() => {
    const cached = usageSummaryCache.get("7d");
    return !cached || Date.now() - cached.fetchedAt > USAGE_CACHE_TTL_MS;
  });
  const [error, setError] = useState<string>();
  const [breakdownTab, setBreakdownTab] = useState<"provider" | "profile">("provider");

  const readyProviders = useMemo(
    () => settings.providers.filter((p) => p.hasSecret),
    [settings.providers],
  );
  const chatGptProviders = useMemo(
    () => readyProviders.filter((p) => p.kind === "chatgpt"),
    [readyProviders],
  );
  const apiProviders = useMemo(
    () => readyProviders.filter((p) => p.kind !== "chatgpt"),
    [readyProviders],
  );

  const loadSummary = useCallback(async (targetRange: ModelUsageRange, force = false) => {
    const cached = usageSummaryCache.get(targetRange);
    if (cached) {
      setSummary(cached.data);
      if (!force && Date.now() - cached.fetchedAt <= USAGE_CACHE_TTL_MS) {
        setLoading(false);
        return;
      }
    }
    setLoading(true);
    setError(undefined);
    try {
      const data = await coreClient.request<ModelUsageSummary>({
        type: "model.usage.summary",
        range: targetRange,
      });
      usageSummaryCache.set(targetRange, { data, fetchedAt: Date.now() });
      setSummary(data);
    } catch (err) {
      if (!usageSummaryCache.has(targetRange)) {
        setError(err instanceof Error ? err.message : "读取本机调用统计失败");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary(range, false);
  }, [loadSummary, range]);

  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = coreClient.onEvent((event) => {
      if (event.type !== "model.usage.recorded") return;
      usageSummaryCache.clear();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void loadSummary(range, true);
      }, 1200);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [loadSummary, range]);

  const totals = summary?.totals;
  const cacheHitRate =
    totals && totals.inputTokens > 0
      ? Math.min(100, Math.round((totals.cachedInputTokens / totals.inputTokens) * 100))
      : 0;
  const hasUsageData = Boolean(totals && totals.requests > 0);
  const chartData = useMemo(
    () =>
      (summary?.daily ?? []).map((point) => ({
        ...point,
        label: formatChartDate(point.date),
      })),
    [summary?.daily],
  );

  return (
    <>
      {/* 1. 套餐额度与账户余额 */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <h3 className="text-xs font-medium text-muted-foreground">套餐额度与账户余额</h3>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 px-1.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={onOpenModels}
          >
            管理服务商
          </Button>
        </div>

        {readyProviders.length === 0 ? (
          <div className="rounded-xl bg-surface ring-1 ring-border/70">
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <WalletIcon />
                </EmptyMedia>
                <EmptyTitle>尚未连接模型服务商</EmptyTitle>
                <EmptyDescription>
                  前往「模型与 Agent」登录 ChatGPT 或填写 API Key 后，可在此查看套餐剩余额度与账户余额。
                </EmptyDescription>
              </EmptyHeader>
              <Button size="sm" variant="outline" onClick={onOpenModels}>
                前往模型与 Agent
              </Button>
            </Empty>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {chatGptProviders.map((provider) => (
              <ChatGptQuotaCard key={provider.id} provider={provider} />
            ))}
            {apiProviders.map((provider) => (
              <ApiProviderBalanceCard key={provider.id} provider={provider} />
            ))}
          </div>
        )}
      </section>

      {/* 2. Lila 本机调用统计 */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">Lila 本机调用统计</h3>
            {summary && (
              <span className="text-xs text-muted-foreground/75 tabular-nums">
                {format(summary.updatedAt, "HH:mm")} 更新
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label="统计时间范围"
              className="inline-flex items-center rounded-lg bg-muted p-0.5"
            >
              {RANGE_OPTIONS.map((opt) => {
                const active = range === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setRange(opt.value)}
                    className={
                      active
                        ? "rounded-md bg-background px-2.5 py-1 text-xs font-medium text-foreground shadow-xs transition-colors"
                        : "rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              title="刷新调用统计"
              aria-label="刷新调用统计"
              disabled={loading}
              onClick={() => void loadSummary(range, true)}
            >
              {loading ? <Spinner /> : <RefreshCwIcon />}
            </Button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive-foreground">
            {error}
          </div>
        )}

        <p className="px-1 text-xs text-muted-foreground/75">
          统计覆盖经由「模型服务商」发出的对话、分析、内置编码与后台归档调用；委派给本机外部 Agent（如 Antigravity / Codex）的任务直接消耗对应本机工具的订阅额度。
        </p>

        {/* KPI 概览卡片 */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {loading && !summary ? (
            <>
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1 rounded-xl bg-surface px-4 py-3.5 ring-1 ring-border/70">
                <span className="text-xs text-muted-foreground">总消耗 Token</span>
                <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                  {formatTokenCount(totals?.totalTokens ?? 0)}
                </span>
                <span className="text-xs text-muted-foreground/75 tabular-nums">
                  输入 {formatTokenCount(totals?.inputTokens ?? 0)} · 输出{" "}
                  {formatTokenCount(totals?.outputTokens ?? 0)}
                </span>
              </div>

              <div className="flex flex-col gap-1 rounded-xl bg-surface px-4 py-3.5 ring-1 ring-border/70">
                <span className="text-xs text-muted-foreground">模型调用次数</span>
                <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                  {(totals?.requests ?? 0).toLocaleString("zh-CN")}
                </span>
                <span className="text-xs text-muted-foreground/75 tabular-nums">
                  平均响应 {formatLatency(totals?.avgLatencyMs ?? 0)}
                </span>
              </div>

              <div className="flex flex-col gap-1 rounded-xl bg-surface px-4 py-3.5 ring-1 ring-border/70">
                <span className="text-xs text-muted-foreground">缓存读取 Token</span>
                <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                  {formatTokenCount(totals?.cachedInputTokens ?? 0)}
                </span>
                <span className="text-xs text-muted-foreground/75 tabular-nums">
                  输入缓存命中率 {cacheHitRate}%
                </span>
              </div>
            </>
          )}
        </div>

        {/* 每日趋势图 */}
        {hasUsageData && chartData.length > 1 && (
          <div className="flex flex-col gap-3 rounded-xl bg-surface p-4 ring-1 ring-border/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">每日 Token 消耗趋势</span>
              <div className="flex items-center gap-3 text-xs text-muted-foreground/75">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-2 rounded-[2px] bg-[var(--chart-1)]" />
                  输入
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block size-2 rounded-[2px] bg-[var(--chart-2)]" />
                  输出
                </span>
              </div>
            </div>

            <ChartContainer config={chartConfig} className="h-[190px] w-full aspect-auto">
              <BarChart data={chartData} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={16}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatTokenCount(Number(v))}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      labelFormatter={(_, payload) => {
                        const first = payload?.[0]?.payload as { date?: string; requests?: number } | undefined;
                        if (!first?.date) return "";
                        return `${first.date}（${first.requests ?? 0} 次调用）`;
                      }}
                    />
                  }
                />
                <Bar
                  dataKey="inputTokens"
                  stackId="tokens"
                  fill="var(--color-inputTokens)"
                  radius={[0, 0, 3, 3]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="outputTokens"
                  stackId="tokens"
                  fill="var(--color-outputTokens)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ChartContainer>
          </div>
        )}

        {/* 明细分布 / 空状态 */}
        {!loading && !hasUsageData ? (
          <div className="rounded-xl bg-surface ring-1 ring-border/70">
            <Empty className="py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ActivityIcon />
                </EmptyMedia>
                <EmptyTitle>所选时间段内暂无调用记录</EmptyTitle>
                <EmptyDescription>
                  Lila 会自动记录本地发出的对话、深度分析、工程师及后台归档调用，完成一次模型调用后将立即在此展示。
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        ) : summary && hasUsageData ? (
          <div className="flex flex-col gap-3 rounded-xl bg-surface p-4 ring-1 ring-border/70">
            <Tabs
              value={breakdownTab}
              onValueChange={(value) => {
                if (value === "provider" || value === "profile") setBreakdownTab(value);
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">消耗分布明细</span>
                <TabsList className="h-7">
                  <TabsTrigger value="provider" className="px-2.5 text-xs">
                    按模型
                  </TabsTrigger>
                  <TabsTrigger value="profile" className="px-2.5 text-xs">
                    按任务
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="provider" className="mt-2 flex flex-col gap-3">
                {summary.byProvider.map((item) => {
                  const pct =
                    summary.totals.totalTokens > 0
                      ? Math.max(1, Math.round((item.totalTokens / summary.totals.totalTokens) * 100))
                      : 0;
                  return (
                    <div
                      key={`${item.providerId}::${item.modelId}`}
                      className="flex flex-col gap-1.5"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-baseline gap-2">
                          <span className="truncate font-mono font-medium text-foreground">
                            {item.modelId}
                          </span>
                          <span className="truncate text-muted-foreground">
                            {formatProviderDisplay({
                              kind: item.providerKind,
                              name: item.providerName,
                            }).title}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
                          <span className="text-muted-foreground">
                            {item.requests} 次 · 输入 {formatTokenCount(item.inputTokens)} / 输出{" "}
                            {formatTokenCount(item.outputTokens)}
                          </span>
                          <span className="font-medium text-foreground">
                            {formatTokenCount(item.totalTokens)}
                          </span>
                        </div>
                      </div>
                      <Progress value={pct} aria-label={`${item.modelId} 占比 ${pct}%`} />
                    </div>
                  );
                })}
              </TabsContent>

              <TabsContent value="profile" className="mt-2 flex flex-col gap-3">
                {summary.byProfile.map((item) => {
                  const pct =
                    summary.totals.totalTokens > 0
                      ? Math.max(1, Math.round((item.totalTokens / summary.totals.totalTokens) * 100))
                      : 0;
                  return (
                    <div key={item.profile} className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-baseline gap-2">
                          <span className="font-medium text-foreground">
                            {profileNames[item.profile]}
                          </span>
                          <span className="text-muted-foreground tabular-nums">
                            {item.requests} 次 · 平均 {formatLatency(item.avgLatencyMs)}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
                          <span className="text-muted-foreground">
                            输入 {formatTokenCount(item.inputTokens)} / 输出{" "}
                            {formatTokenCount(item.outputTokens)}
                          </span>
                          <span className="font-medium text-foreground">
                            {formatTokenCount(item.totalTokens)}
                          </span>
                        </div>
                      </div>
                      <Progress
                        value={pct}
                        aria-label={`${profileNames[item.profile]} 占比 ${pct}%`}
                      />
                    </div>
                  );
                })}
              </TabsContent>
            </Tabs>
          </div>
        ) : null}
      </section>
    </>
  );
}
