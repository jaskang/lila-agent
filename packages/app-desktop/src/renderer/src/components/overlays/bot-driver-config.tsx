import type {
  AgyAcpMode,
  BotExecutorConfig,
  BotExecutorKind,
  BotModelOverride,
  CodingExecutorKind,
  ModelProfileKey,
  ModelReasoningEffort,
  ModelSettingsSnapshot,
} from "@lila/protocol";
import {
  CheckIcon,
  CpuIcon,
  RefreshCwIcon,
  TerminalIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { StatusDot } from "@/components/icons/brand-icons";
import { ModelIdCombobox } from "@/components/overlays/model-id-combobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EXECUTOR_DISPLAY_NAMES,
  isExternalAgentExecutor,
} from "@/lib/formatters";
import {
  formatProviderDisplay,
  getReasoningEffortOptions,
  REASONING_EFFORT_LABELS,
  supportsReasoningEffort,
} from "@/lib/model-presets";
import { cn } from "@/lib/utils";
import {
  isDesktopOffline,
  type SpaceBot,
  useWorkspaceStore,
} from "@/store/workspace-store";

export interface BotDriverValue {
  executorKind: BotExecutorKind;
  executorConfig: BotExecutorConfig | null;
}

const EXTERNAL_AGENTS: CodingExecutorKind[] = ["agy_acp", "codex_app_server"];

export function describeBotDriver(
  bot: Pick<SpaceBot, "isLead" | "modelProfile" | "executorKind" | "executorConfig">,
  settings: ModelSettingsSnapshot | null,
): {
  mode: "external_agent" | "model";
  badgeLabel: string;
  detailLabel: string;
  hasCustomModel: boolean;
} {
  const kind = bot.executorKind ?? "builtin";
  const cfg = bot.executorConfig ?? null;

  if (isExternalAgentExecutor(kind)) {
    const meta = EXECUTOR_DISPLAY_NAMES[kind];
    const extras = [
      cfg?.model,
      kind === "agy_acp" && cfg?.mode && cfg.mode !== "auto" ? cfg.mode : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      mode: "external_agent",
      badgeLabel: `外部 Agent · ${meta.shortLabel}`,
      detailLabel: extras ? `${meta.label}（${extras}）` : `${meta.label} · 跟随本机默认`,
      hasCustomModel: Boolean(cfg?.model),
    };
  }

  const override = cfg?.modelOverride;
  if (override?.providerId && override?.modelId) {
    const provider = settings?.providers.find((p) => p.id === override.providerId);
    const providerTitle = provider
      ? formatProviderDisplay(provider).title
      : override.providerId;
    const effortSuffix = override.reasoningEffort
      ? ` · ${REASONING_EFFORT_LABELS[override.reasoningEffort]}`
      : "";
    return {
      mode: "model",
      badgeLabel: kind === "pi_coding" ? "模型驱动 · 内置编码" : "模型驱动 · 自定义",
      detailLabel: `${providerTitle} / ${override.modelId}${effortSuffix}`,
      hasCustomModel: true,
    };
  }

  const profileKey: ModelProfileKey =
    bot.modelProfile ??
    (bot.isLead ? "lead" : kind === "pi_coding" ? "worker_coding" : "worker_reasoning");
  const binding = settings?.profiles.find((p) => p.profile === profileKey);
  const provider = binding
    ? settings?.providers.find((p) => p.id === binding.providerId)
    : undefined;
  const providerTitle = provider ? formatProviderDisplay(provider).title : null;
  const effortSuffix = binding?.reasoningEffort
    ? ` · ${REASONING_EFFORT_LABELS[binding.reasoningEffort]}`
    : "";
  const modelDisplay = binding?.modelId
    ? providerTitle
      ? `${providerTitle} / ${binding.modelId}${effortSuffix}`
      : `${binding.modelId}${effortSuffix}`
    : "跟随系统默认";

  return {
    mode: "model",
    badgeLabel: kind === "pi_coding" ? "模型驱动 · 内置编码" : "模型驱动 · 跟随默认",
    detailLabel: modelDisplay,
    hasCustomModel: false,
  };
}

export function BotDriverEditor({
  isLead = false,
  roleKey,
  value,
  onChange,
}: {
  isLead?: boolean;
  roleKey?: string;
  value: BotDriverValue;
  onChange: (next: BotDriverValue) => void;
}) {
  const modelSettings = useWorkspaceStore((s) => s.modelSettings);
  const executorStatuses = useWorkspaceStore((s) => s.executorStatuses);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const refreshExecutorStatuses = useWorkspaceStore((s) => s.refreshExecutorStatuses);
  const [refreshing, setRefreshing] = useState(false);

  const isExternal = !isLead && isExternalAgentExecutor(value.executorKind);
  const driverMode: "model" | "external" = isExternal ? "external" : "model";
  const cfg = value.executorConfig ?? {};

  const providers = modelSettings?.providers ?? [];
  const readyProviders = providers.filter((p) => p.hasSecret);
  const currentOverride = cfg.modelOverride ?? null;
  const useCustomModel = Boolean(currentOverride?.providerId);

  const selectedProvider =
    providers.find((p) => p.id === currentOverride?.providerId) ??
    readyProviders[0] ??
    providers[0];

  const agyStatus = executorStatuses.find((st) => st.kind === "agy_acp");
  const agyModels = agyStatus?.availableModels ?? [];
  const agyThoughtLevels = agyStatus?.availableThoughtLevels ?? [
    { id: "low", name: "Low" },
    { id: "medium", name: "Medium" },
    { id: "high", name: "High" },
    { id: "xhigh", name: "Extra" },
  ];
  const agyModes = agyStatus?.availableModes ?? [
    { id: "auto", name: "Auto（推荐）" },
    { id: "accept-edits", name: "Accept edits" },
    { id: "default", name: "Default" },
    { id: "plan", name: "Plan" },
  ];

  const defaultProfileKey: ModelProfileKey = isLead
    ? "lead"
    : value.executorKind === "pi_coding"
      ? "worker_coding"
      : "worker_reasoning";
  const defaultBinding = modelSettings?.profiles.find(
    (p) => p.profile === defaultProfileKey,
  );
  const defaultProvider = defaultBinding
    ? providers.find((p) => p.id === defaultBinding.providerId)
    : undefined;

  useEffect(() => {
    if (!isLead && coreStatus === "connected" && executorStatuses.length === 0) {
      setRefreshing(true);
      void refreshExecutorStatuses().finally(() => setRefreshing(false));
    }
  }, [coreStatus, executorStatuses.length, isLead, refreshExecutorStatuses]);

  const setModelMode = (enableCodingTools: boolean, override: BotModelOverride | null) => {
    const nextKind: BotExecutorKind = isLead
      ? "builtin"
      : enableCodingTools
        ? "pi_coding"
        : "builtin";
    onChange({
      executorKind: nextKind,
      executorConfig: override ? { modelOverride: override } : null,
    });
  };

  const setExternalMode = (agentKind: CodingExecutorKind) => {
    const preserved =
      value.executorKind === agentKind && value.executorConfig
        ? {
            model: value.executorConfig.model,
            reasoningEffort: value.executorConfig.reasoningEffort,
            mode: value.executorConfig.mode,
            sandboxMode: value.executorConfig.sandboxMode,
          }
        : {};
    onChange({
      executorKind: agentKind,
      executorConfig: preserved,
    });
  };

  const switchDriverMode = (mode: "model" | "external") => {
    if (mode === driverMode) return;
    if (mode === "model") {
      setModelMode(roleKey === "engineer", null);
    } else {
      const preferred =
        EXTERNAL_AGENTS.find(
          (k) => executorStatuses.find((st) => st.kind === k)?.available,
        ) ?? "agy_acp";
      setExternalMode(preferred);
    }
  };

  const selectedExternalStatus = isExternal
    ? executorStatuses.find((st) => st.kind === value.executorKind)
    : undefined;
  const externalUnavailable = Boolean(
    isExternal && selectedExternalStatus && !selectedExternalStatus.available,
  );

  return (
    <div className="flex flex-col gap-3">
      {!isLead && (
        <Tabs
          value={driverMode}
          onValueChange={(v) => {
            if (v === "model" || v === "external") switchDriverMode(v);
          }}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="model" className="gap-1.5 text-xs">
              <CpuIcon className="size-3.5" />
              <span>模型驱动（Lila 内置）</span>
            </TabsTrigger>
            <TabsTrigger value="external" className="gap-1.5 text-xs">
              <TerminalIcon className="size-3.5" />
              <span>外部 Agent（本机代理）</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {driverMode === "model" ? (
        <div className="flex flex-col gap-3 rounded-xl bg-surface p-3.5 ring-1 ring-border/70">
          {isLead && (
            <p className="text-xs leading-relaxed text-muted-foreground">
              总管负责日常对话、定时简报与写操作审批编排，固定由模型服务商驱动；你可以跟随全局默认，或单独为当前空间指定模型。
            </p>
          )}

          {/* Default vs Custom model choice */}
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={!useCustomModel}
              onClick={() =>
                setModelMode(value.executorKind === "pi_coding", null)
              }
              className={cn(
                "flex flex-col gap-0.5 rounded-lg px-3 py-2 text-left text-xs transition-colors",
                !useCustomModel
                  ? "bg-background text-foreground shadow-2xs ring-1 ring-ring"
                  : "bg-background/50 text-muted-foreground ring-1 ring-border/60 hover:bg-background hover:text-foreground",
              )}
            >
              <span className="flex items-center justify-between gap-2 font-medium">
                <span>跟随系统默认</span>
                {!useCustomModel && <CheckIcon className="size-3.5 shrink-0" />}
              </span>
              <span className="truncate font-mono text-xs text-muted-foreground">
                {defaultBinding?.modelId
                  ? `${defaultProvider ? `${formatProviderDisplay(defaultProvider).title} · ` : ""}${defaultBinding.modelId}`
                  : "使用全局默认模型"}
              </span>
            </button>

            <button
              type="button"
              aria-pressed={useCustomModel}
              disabled={readyProviders.length === 0}
              onClick={() => {
                const targetProvider = selectedProvider ?? readyProviders[0];
                if (!targetProvider) return;
                const fallbackModel =
                  (defaultBinding?.providerId === targetProvider.id
                    ? defaultBinding.modelId
                    : "") || "";
                setModelMode(value.executorKind === "pi_coding", {
                  providerId: targetProvider.id,
                  modelId: fallbackModel,
                });
              }}
              className={cn(
                "flex flex-col gap-0.5 rounded-lg px-3 py-2 text-left text-xs transition-colors disabled:opacity-50",
                useCustomModel
                  ? "bg-background text-foreground shadow-2xs ring-1 ring-ring"
                  : "bg-background/50 text-muted-foreground ring-1 ring-border/60 hover:bg-background hover:text-foreground",
              )}
            >
              <span className="flex items-center justify-between gap-2 font-medium">
                <span>单独指定模型</span>
                {useCustomModel && <CheckIcon className="size-3.5 shrink-0" />}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {readyProviders.length > 0
                  ? "从已接入服务商中任选模型"
                  : "请先在应用设置中接入模型服务商"}
              </span>
            </button>
          </div>

          {useCustomModel && selectedProvider && (
            <div className="grid grid-cols-1 gap-2.5 border-t border-border/70 pt-2.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="bot-model-provider" className="text-xs">
                  模型服务商
                </Label>
                <NativeSelect
                  id="bot-model-provider"
                  size="sm"
                  value={currentOverride?.providerId ?? selectedProvider.id}
                  onChange={(e) => {
                    setModelMode(value.executorKind === "pi_coding", {
                      providerId: e.target.value,
                      modelId: "",
                    });
                  }}
                  className="w-full bg-background text-xs"
                >
                  {providers.map((p) => (
                    <NativeSelectOption
                      key={p.id}
                      value={p.id}
                      disabled={!p.hasSecret}
                    >
                      {formatProviderDisplay(p).title}
                      {p.hasSecret ? "" : "（未就绪）"}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="bot-model-id" className="text-xs">
                  模型名称
                </Label>
                <ModelIdCombobox
                  key={selectedProvider.id}
                  id="bot-model-id"
                  value={currentOverride?.modelId ?? ""}
                  kind={selectedProvider.kind}
                  providerId={selectedProvider.id}
                  baseUrl={selectedProvider.baseUrl}
                  disabled={!selectedProvider.hasSecret}
                  placeholder="选择或输入模型 ID"
                  className="w-full"
                  onChange={(modelId) =>
                    setModelMode(value.executorKind === "pi_coding", {
                      providerId: selectedProvider.id,
                      modelId,
                      reasoningEffort: currentOverride?.reasoningEffort,
                    })
                  }
                />
              </div>

              {supportsReasoningEffort(selectedProvider.kind) && (
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <Label className="text-xs">推理档位（思考深度）</Label>
                  <div className="grid grid-cols-5 gap-1 rounded-lg bg-background p-1 ring-1 ring-border">
                    {getReasoningEffortOptions(selectedProvider.kind).map((opt) => {
                      const active = (currentOverride?.reasoningEffort ?? "") === opt.value;
                      return (
                        <button
                          key={opt.value || "default"}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setModelMode(value.executorKind === "pi_coding", {
                              providerId: selectedProvider.id,
                              modelId: currentOverride?.modelId ?? "",
                              reasoningEffort: (opt.value || undefined) as
                                | ModelReasoningEffort
                                | undefined,
                            })
                          }
                          className={cn(
                            "h-7 rounded-md px-2 text-xs font-medium transition-colors",
                            active
                              ? "bg-accent text-accent-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {!isLead && (
            <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-border/70 pt-2.5 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-foreground">
                  启用本地代码工具（内置编码兜底）
                </div>
                <div className="text-muted-foreground">
                  无需外部 CLI，在本地沙箱读改文件与跑测试；重度编码建议切至「外部 Agent」。
                </div>
              </div>
              <Switch
                checked={value.executorKind === "pi_coding"}
                onCheckedChange={(checked) =>
                  setModelMode(checked, currentOverride)
                }
                aria-label="启用本地代码工具"
              />
            </label>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl bg-surface p-3.5 ring-1 ring-border/70">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              选择本机已登录的外部 Agent
            </span>
            {coreStatus === "connected" && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={refreshing}
                className="h-6 gap-1 px-2 text-xs text-muted-foreground"
                onClick={() => {
                  setRefreshing(true);
                  void refreshExecutorStatuses().finally(() => setRefreshing(false));
                }}
              >
                <RefreshCwIcon
                  className={cn("size-3", refreshing && "animate-spin")}
                />
                <span>重新检测</span>
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {EXTERNAL_AGENTS.map((agentKind) => {
              const meta = EXECUTOR_DISPLAY_NAMES[agentKind];
              const st = executorStatuses.find((item) => item.kind === agentKind);
              const selected = value.executorKind === agentKind;
              const available = Boolean(st?.available);
              const tone = available
                ? "success"
                : st?.authenticated === false
                  ? "warning"
                  : "muted";
              return (
                <button
                  key={agentKind}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setExternalMode(agentKind)}
                  className={cn(
                    "flex flex-col gap-1 rounded-lg p-2.5 text-left transition-colors",
                    selected
                      ? "bg-background shadow-2xs ring-1 ring-ring"
                      : "bg-background/50 ring-1 ring-border/60 hover:bg-background",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {meta.label}
                    </span>
                    <StatusDot tone={tone} />
                  </div>
                  <span className="truncate text-xs text-muted-foreground">
                    {!st
                      ? refreshing
                        ? "检测中…"
                        : "待检测"
                      : available
                        ? st.version || "已就绪"
                        : st.reason || "本机未检测到"}
                  </span>
                </button>
              );
            })}
          </div>

          {externalUnavailable && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning-foreground">
              <span>
                {selectedExternalStatus?.reason || "当前外部 Agent 在本机未就绪"}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => switchDriverMode("model")}
              >
                改用模型驱动
              </Button>
            </div>
          )}

          {value.executorKind === "agy_acp" && (
            <div className="grid grid-cols-1 gap-2 border-t border-border/70 pt-2.5 sm:grid-cols-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">agy 模型</span>
                <NativeSelect
                  size="sm"
                  value={cfg.model ?? ""}
                  onChange={(e) =>
                    onChange({
                      executorKind: "agy_acp",
                      executorConfig: {
                        ...cfg,
                        modelOverride: undefined,
                        model: e.target.value || undefined,
                      },
                    })
                  }
                  className="w-full bg-background text-xs"
                >
                  <NativeSelectOption value="">跟随本机默认</NativeSelectOption>
                  {cfg.model && !agyModels.some((m) => m.id === cfg.model) && (
                    <NativeSelectOption value={cfg.model}>
                      {cfg.model}
                    </NativeSelectOption>
                  )}
                  {agyModels.map((m) => (
                    <NativeSelectOption key={m.id} value={m.id}>
                      {m.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">思考深度</span>
                <NativeSelect
                  size="sm"
                  value={cfg.reasoningEffort ?? ""}
                  onChange={(e) =>
                    onChange({
                      executorKind: "agy_acp",
                      executorConfig: {
                        ...cfg,
                        modelOverride: undefined,
                        reasoningEffort: e.target.value || undefined,
                      },
                    })
                  }
                  className="w-full bg-background text-xs"
                >
                  <NativeSelectOption value="">跟随默认</NativeSelectOption>
                  {agyThoughtLevels.map((lv) => (
                    <NativeSelectOption key={lv.id} value={lv.id}>
                      {lv.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">权限模式</span>
                <NativeSelect
                  size="sm"
                  value={cfg.mode ?? "auto"}
                  onChange={(e) =>
                    onChange({
                      executorKind: "agy_acp",
                      executorConfig: {
                        ...cfg,
                        modelOverride: undefined,
                        mode: e.target.value as AgyAcpMode,
                      },
                    })
                  }
                  className="w-full bg-background text-xs"
                >
                  {agyModes.map((md) => (
                    <NativeSelectOption key={md.id} value={md.id}>
                      {md.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
            </div>
          )}

          {value.executorKind === "codex_app_server" && (
            <div className="flex flex-col gap-1 border-t border-border/70 pt-2.5">
              <span className="text-xs text-muted-foreground">沙箱权限</span>
              <NativeSelect
                size="sm"
                value={cfg.sandboxMode ?? "workspace-write"}
                onChange={(e) =>
                  onChange({
                    executorKind: "codex_app_server",
                    executorConfig: {
                      ...cfg,
                      modelOverride: undefined,
                      sandboxMode: e.target.value as "read-only" | "workspace-write",
                    },
                  })
                }
                className="w-full bg-background text-xs sm:w-64"
              >
                <NativeSelectOption value="workspace-write">
                  允许修改绑定工作区（默认）
                </NativeSelectOption>
                <NativeSelectOption value="read-only">
                  仅只读排查（不修改文件）
                </NativeSelectOption>
              </NativeSelect>
            </div>
          )}

          <p className="text-xs leading-relaxed text-muted-foreground/85">
            外部 Agent 直接复用本机登录额度执行，自动挂载空间只读记忆与动态；所有对外写操作（发消息、建 PR）依然由 Lila 签字确认。
          </p>
        </div>
      )}
    </div>
  );
}

export function BotConfigDialog({
  bot,
  onClose,
}: {
  bot: SpaceBot | null;
  onClose: () => void;
}) {
  const updateBotExecutor = useWorkspaceStore((s) => s.updateBotExecutor);
  const offline = useWorkspaceStore(isDesktopOffline);
  const isLead = Boolean(bot?.isLead ?? bot?.id.startsWith("lead"));

  const [driver, setDriver] = useState<BotDriverValue>({
    executorKind: bot?.executorKind ?? "builtin",
    executorConfig: bot?.executorConfig ?? null,
  });

  useEffect(() => {
    if (!bot) return;
    setDriver({
      executorKind: bot.executorKind ?? "builtin",
      executorConfig: bot.executorConfig ?? null,
    });
  }, [bot]);

  const override = driver.executorConfig?.modelOverride;
  const incompleteCustomModel = Boolean(
    !isExternalAgentExecutor(driver.executorKind) &&
      override &&
      (!override.providerId || !override.modelId.trim()),
  );

  const save = () => {
    if (!bot || incompleteCustomModel || offline) return;
    updateBotExecutor(bot.id, driver.executorKind, driver.executorConfig);
    onClose();
  };

  return (
    <Dialog
      open={bot !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle className="text-base">
              配置「{bot?.name ?? "成员"}」的驱动方式
            </DialogTitle>
            {bot && (
              <Badge variant="secondary" className="h-5 text-xs font-normal">
                {isLead ? "空间总管" : "专业成员"}
              </Badge>
            )}
          </div>
          <DialogDescription className="text-xs">
            {isLead
              ? "选择当前空间总管使用的模型服务商与模型。"
              : "选择由 Lila 通过模型服务商驱动，或直接委派给本机已登录的外部 Agent。"}
          </DialogDescription>
        </DialogHeader>

        {bot && (
          <BotDriverEditor
            isLead={isLead}
            roleKey={bot.roleKey}
            value={driver}
            onChange={setDriver}
          />
        )}

        <DialogFooter className="pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            取消
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={offline || incompleteCustomModel}
            onClick={save}
          >
            保存配置
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
