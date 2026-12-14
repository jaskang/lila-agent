import type {
  CodingExecutorKind,
  ModelProfileKey,
  ModelProviderTestResult,
  ModelProviderView,
  ModelSettingsSnapshot,
} from "@lila/protocol";
import {
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  RefreshCwIcon,
  TerminalIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { StatusDot } from "@/components/icons/brand-icons";
import { ConfirmDialog } from "@/components/overlays/confirm-dialog";
import {
  ChatGptLogin,
  ModelBindingDialog,
  profileNames,
  TestStatus,
} from "@/components/overlays/model-binding-dialog";
import { invalidateModelCache } from "@/components/overlays/model-id-combobox";
import { ModelProviderDialog } from "@/components/overlays/model-provider-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { EXECUTOR_DISPLAY_NAMES } from "@/lib/formatters";
import {
  formatProviderDisplay,
  REASONING_EFFORT_LABELS,
} from "@/lib/model-presets";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";

const CORE_PROFILE_ORDER: ModelProfileKey[] = ["lead", "utility"];
const FALLBACK_PROFILE_ORDER: ModelProfileKey[] = ["worker_reasoning", "worker_coding"];
const EXTERNAL_AGENT_ORDER: CodingExecutorKind[] = ["agy_acp", "codex_app_server"];

const PROFILE_DESCRIPTIONS: Record<ModelProfileKey, string> = {
  lead: "各空间总管默认使用的对话与编排模型（可在空间内按成员单独覆写）",
  utility: "后台上下文压缩、记忆提炼与定时简报（仅走模型服务商 API）",
  worker_reasoning: "事务 / 调研 / 运营等内置成员未单独指定模型时的默认回退",
  worker_coding: "工程师未选用外部 Agent、使用 Lila 内置编码兜底时的默认模型",
};

export function ModelSettingsPanel({
  settings,
  adding,
  onAdded,
  onOpenUsage,
}: {
  settings: ModelSettingsSnapshot;
  adding: boolean;
  onAdded: () => void;
  onOpenUsage?: () => void;
}) {
  const test = useWorkspaceStore((s) => s.testModelProvider);
  const logout = useWorkspaceStore((s) => s.logoutChatGpt);
  const remove = useWorkspaceStore((s) => s.deleteModelProvider);
  const executorStatuses = useWorkspaceStore((s) => s.executorStatuses);
  const refreshExecutorStatuses = useWorkspaceStore((s) => s.refreshExecutorStatuses);
  const [edit, setEdit] = useState<ModelProviderView>();
  const [confirm, setConfirm] = useState<ModelProviderView>();
  const [binding, setBinding] = useState<{
    profile: ModelProfileKey;
    initialId?: string;
    initialModel?: string;
  }>();
  const [busy, setBusy] = useState<string>();
  const [results, setResults] = useState<Record<string, ModelProviderTestResult | undefined>>({});
  const [showFallbackProfiles, setShowFallbackProfiles] = useState(false);
  const [refreshingAgents, setRefreshingAgents] = useState(false);

  useEffect(() => {
    if (executorStatuses.length === 0) {
      setRefreshingAgents(true);
      void refreshExecutorStatuses().finally(() => setRefreshingAgents(false));
    }
  }, [executorStatuses.length, refreshExecutorStatuses]);

  const { providers, profiles } = settings;
  const providerById = new Map(providers.map((p) => [p.id, p]));
  const profileByKey = new Map(profiles.map((p) => [p.profile, p]));
  const lead = profileByKey.get("lead");
  const hasReadyProvider = providers.some((p) => p.hasSecret);
  const readyCount = providers.filter((p) => p.hasSecret).length;
  const externalAgents = EXTERNAL_AGENT_ORDER.map((kind) => ({
    kind,
    meta: EXECUTOR_DISPLAY_NAMES[kind],
    status: executorStatuses.find((st) => st.kind === kind),
  }));
  const readyAgentCount = externalAgents.filter((a) => a.status?.available).length;

  const uses = profiles
    .filter((p) => p.providerId === confirm?.id)
    .map((p) => profileNames[p.profile]);
  const signingOut = confirm?.kind === "chatgpt" && confirm.hasSecret;

  const record = (id: string, result?: ModelProviderTestResult) => {
    setResults((prev) => ({ ...prev, [id]: result }));
  };

  const connected = (id: string) => {
    onAdded();
    record(id);
    setBinding({ profile: "lead", initialId: id });
  };

  const verify = async (id: string) => {
    setBusy(id);
    const modelId =
      profiles.find((p) => p.providerId === id && p.profile === "lead")?.modelId ??
      profiles.find((p) => p.providerId === id)?.modelId;
    record(id, await test({ providerId: id, modelId }));
    setBusy(undefined);
  };

  const change = (profile: ModelProfileKey, p?: ModelProviderView) => {
    const tested = p && results[p.id];
    setBinding({
      profile,
      initialId: p?.id,
      initialModel: tested?.ok ? tested.modelId : undefined,
    });
  };

  const renderProfileRow = (profileKey: ModelProfileKey) => {
    const item = profileByKey.get(profileKey);
    const provider = item ? providerById.get(item.providerId) : undefined;
    const display = provider ? formatProviderDisplay(provider) : null;
    const isLead = profileKey === "lead";
    const ready = Boolean(provider?.hasSecret && item?.modelId);

    return (
      <div
        key={profileKey}
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
      >
        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground">
              {profileNames[profileKey]}
            </span>
            {isLead && (
              <Badge
                variant="secondary"
                className="h-5 bg-background px-1.5 text-xs font-normal ring-1 ring-border"
              >
                默认
              </Badge>
            )}
          </div>
          <span className="truncate text-xs text-muted-foreground">
            {PROFILE_DESCRIPTIONS[profileKey]}
          </span>
        </div>

        <div className="flex min-w-0 items-center gap-3">
          <div className="flex min-w-0 flex-col items-end gap-0.5 text-right">
            <div className="flex max-w-[260px] items-center gap-1.5">
              <StatusDot tone={ready ? "success" : "warning"} />
              <span
                className="truncate font-mono text-xs font-medium text-foreground"
                title={item?.modelId || "未选择模型"}
              >
                {item?.modelId || "未选择模型"}
              </span>
              {item?.reasoningEffort && (
                <Badge
                  variant="secondary"
                  className="h-4 shrink-0 bg-background px-1.5 text-xs font-normal text-muted-foreground ring-1 ring-border/70"
                  title={`推理档位：${REASONING_EFFORT_LABELS[item.reasoningEffort]}`}
                >
                  {REASONING_EFFORT_LABELS[item.reasoningEffort]}
                </Badge>
              )}
            </div>
            <span
              className="max-w-[260px] truncate text-xs text-muted-foreground/75"
              title={provider?.name}
            >
              {!provider
                ? "未选择服务商"
                : !provider.hasSecret
                  ? `${display?.title} · ${provider.kind === "chatgpt" ? "需重新登录" : "缺少密钥"}`
                  : display?.title}
            </span>
          </div>

          <Button
            size="sm"
            variant="outline"
            disabled={!hasReadyProvider}
            onClick={() => change(profileKey)}
          >
            更换
          </Button>
        </div>
      </div>
    );
  };

  return (
    <>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Lila 的日常对话、简报归档与常规任务由「模型服务商」驱动；复杂编码任务可直接委派给本机已登录的「外部 Agent」，各空间的每个成员均可单独指定驱动方式。
      </p>

      {/* 1. 系统默认模型 */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <h3 className="text-xs font-medium text-muted-foreground">系统默认模型</h3>
          {onOpenUsage && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-6 gap-1 px-1.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={onOpenUsage}
            >
              <span>查看用量与额度</span>
              <ArrowUpRightIcon className="size-3.5" />
            </Button>
          )}
        </div>

        <div className="divide-y divide-border/70 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
          {CORE_PROFILE_ORDER.map(renderProfileRow)}
        </div>

        <div className="flex flex-col gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => setShowFallbackProfiles((v) => !v)}
            className="inline-flex w-fit items-center gap-1 px-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {showFallbackProfiles ? (
              <ChevronDownIcon className="size-3.5" />
            ) : (
              <ChevronRightIcon className="size-3.5" />
            )}
            <span>专业成员兜底默认（深度分析 / 内置编码）</span>
          </button>
          {showFallbackProfiles && (
            <div className="divide-y divide-border/70 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
              {FALLBACK_PROFILE_ORDER.map(renderProfileRow)}
            </div>
          )}
        </div>
      </section>

      {/* 2. 模型服务商 */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex flex-col gap-0.5">
            <h3 className="text-xs font-medium text-muted-foreground">模型服务商（LLM API）</h3>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            {readyCount} / {providers.length} 已就绪
          </span>
        </div>

        <div className="divide-y divide-border/70 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
          {providers.map((p) => {
            const plan = p.kind === "chatgpt";
            const display = formatProviderDisplay(p);
            const used = profiles.filter((item) => item.providerId === p.id);
            const isLeadProvider = lead?.providerId === p.id;
            const testResult = results[p.id];

            const statusTone =
              testResult && !testResult.ok
                ? ("destructive" as const)
                : p.hasSecret
                  ? ("success" as const)
                  : ("warning" as const);
            const statusText =
              testResult && !testResult.ok
                ? "连接异常"
                : plan
                  ? p.hasSecret
                    ? "已授权"
                    : "已退出"
                  : !p.hasSecret
                    ? "缺少密钥"
                    : p.secretSource === "env"
                      ? "环境变量"
                      : "已连接";

            return (
              <div key={p.id} className="flex flex-col gap-2 px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 basis-52 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground" title={p.name}>
                        {display.title}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <StatusDot tone={statusTone} />
                        <span>{statusText}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="truncate" title={p.baseUrl || p.name}>
                        {display.subtitle}
                      </span>
                      {used.length > 0 && (
                        <>
                          <span aria-hidden="true" className="text-border">
                            ·
                          </span>
                          <span className="truncate">
                            用于 {used.map((item) => profileNames[item.profile]).join("、")}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {p.hasSecret ? (
                      (!plan || used.length > 0) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => verify(p.id)}
                          disabled={Boolean(busy)}
                          title={plan ? "测试会消耗少量 ChatGPT 套餐额度" : undefined}
                        >
                          {busy === p.id && <Spinner />}
                          测试连接
                        </Button>
                      )
                    ) : plan ? (
                      <ChatGptLogin account={p} onConnected={connected} />
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => setEdit(p)}>
                        填写 API Key
                      </Button>
                    )}

                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            disabled={busy === p.id}
                            aria-label={p.name + " 更多操作"}
                          />
                        }
                      >
                        <EllipsisIcon />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuGroup>
                          {p.hasSecret && !isLeadProvider && (
                            <DropdownMenuItem onClick={() => change("lead", p)}>
                              设为对话模型
                            </DropdownMenuItem>
                          )}
                          {onOpenUsage && p.hasSecret && (
                            <DropdownMenuItem onClick={onOpenUsage}>
                              查看用量与额度
                            </DropdownMenuItem>
                          )}
                          {!plan && (
                            <DropdownMenuItem onClick={() => setEdit(p)}>编辑配置</DropdownMenuItem>
                          )}
                          {plan && p.hasSecret && (
                            <DropdownMenuItem onClick={() => setEdit(p)}>重新授权</DropdownMenuItem>
                          )}
                        </DropdownMenuGroup>
                        {((plan && p.hasSecret) || providers.length > 1) && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setConfirm(p)}
                              >
                                {plan && p.hasSecret ? "退出账号" : "移除服务商"}
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                          </>
                        )}
                        {plan && !p.hasSecret && providers.length === 1 && (
                          <DropdownMenuGroup>
                            <DropdownMenuItem disabled>至少保留一个服务商</DropdownMenuItem>
                          </DropdownMenuGroup>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                <TestStatus result={testResult} />
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. 外部 Agent（本机代理） */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">
              外部 Agent（本机代理）
            </h3>
            <span className="text-xs text-muted-foreground/75 tabular-nums">
              {readyAgentCount} / {externalAgents.length} 已就绪
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={refreshingAgents}
            className="h-6 gap-1 px-1.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              setRefreshingAgents(true);
              void refreshExecutorStatuses().finally(() => setRefreshingAgents(false));
            }}
          >
            <RefreshCwIcon
              className={cn("size-3", refreshingAgents && "animate-spin")}
            />
            <span>{refreshingAgents ? "检测中…" : "重新检测"}</span>
          </Button>
        </div>

        <div className="divide-y divide-border/70 overflow-hidden rounded-xl bg-surface ring-1 ring-border/70">
          {externalAgents.map(({ kind, meta, status }) => {
            const available = Boolean(status?.available);
            const needsAuth = status?.authenticated === false;
            const tone = available ? "success" : needsAuth ? "warning" : "muted";
            const statusText = !status
              ? refreshingAgents
                ? "检测中…"
                : "未检测"
              : available
                ? status.version
                  ? `已就绪 · ${status.version}`
                  : "已就绪"
                : needsAuth
                  ? "未登录"
                  : "未检测到";
            const modelsCount = status?.availableModels?.length ?? 0;

            return (
              <div
                key={kind}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
                  <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-foreground ring-1 ring-border">
                    <TerminalIcon className="size-4" />
                  </span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {meta.label}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <StatusDot tone={tone} />
                        <span>{statusText}</span>
                      </span>
                      {available && modelsCount > 0 && (
                        <Badge
                          variant="secondary"
                          className="h-5 bg-background px-1.5 text-xs font-normal text-muted-foreground ring-1 ring-border tabular-nums"
                        >
                          {modelsCount} 个可用模型
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {!available && status?.reason ? status.reason : meta.description}
                    </p>
                  </div>
                </div>
                <Badge
                  variant="secondary"
                  className={cn(
                    "h-5 shrink-0 rounded-md px-2 text-xs font-medium",
                    available
                      ? "bg-success/10 text-success-foreground"
                      : "bg-background text-muted-foreground ring-1 ring-border",
                  )}
                >
                  {available ? "可指派给成员" : "本机未就绪"}
                </Badge>
              </div>
            );
          })}
        </div>
        <p className="px-1 text-xs leading-relaxed text-muted-foreground/75">
          在「空间设置 → 团队成员」或添加新成员时，可直接为工程师等专业成员选择外部 Agent 驱动。任务执行消耗对应本机工具的订阅额度，不计入下方模型 API Token 统计。
        </p>
      </section>

      {(adding || edit) && (
        <ModelProviderDialog
          provider={edit}
          defaultModel={profiles.find((item) => item.providerId === edit?.id)?.modelId}
          onSaved={record}
          onClose={() => {
            setEdit(undefined);
            onAdded();
          }}
          onConnected={(id) => {
            setEdit(undefined);
            connected(id);
          }}
        />
      )}
      {binding && (
        <ModelBindingDialog
          {...binding}
          settings={settings}
          onTest={record}
          onClose={() => setBinding(undefined)}
        />
      )}
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirm(undefined);
          }}
          title={
            signingOut
              ? "退出 ChatGPT？"
              : uses.length
                ? "请先更换使用中的模型"
                : "移除模型服务商？"
          }
          description={
            signingOut
              ? `将清除此设备上「${confirm.name}」的登录凭据。${uses.length ? uses.join("、") + " 将暂停使用该账号。" : ""}`
              : uses.length
                ? `${uses.join("、")}仍使用「${confirm.name}」。请先选择其他服务商和模型，再移除。`
                : `从本机移除「${confirm.name}」及其配置。`
          }
          confirmLabel={signingOut ? "退出账号" : uses.length ? "更换模型" : "确认移除"}
          destructive={signingOut || !uses.length}
          onConfirm={async () => {
            const first = profiles.find((p) => p.providerId === confirm.id);
            if (!signingOut && first) {
              change(first.profile);
              return;
            }
            setBusy(confirm.id);
            if (signingOut) await logout(confirm.id);
            else await remove(confirm.id);
            invalidateModelCache(confirm.id);
            record(confirm.id);
            setBusy(undefined);
          }}
        />
      )}
    </>
  );
}
