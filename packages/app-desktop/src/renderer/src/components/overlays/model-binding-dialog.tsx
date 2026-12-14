import type {
  ModelProfileKey,
  ModelProviderTestResult,
  ModelProviderView,
  ModelReasoningEffort,
  ModelSettingsSnapshot,
} from "@lila/protocol";
import { ExternalLinkIcon, CheckCircle2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import {
  getReasoningEffortOptions,
  supportsReasoningEffort,
} from "@/lib/model-presets";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";
import { invalidateModelCache, ModelIdCombobox } from "./model-id-combobox";

export const profileNames: Record<ModelProfileKey, string> = {
  lead: "对话",
  worker_reasoning: "深度分析",
  worker_coding: "工程师",
  utility: "后台归档与简报",
};

export function ChatGptLogin({
  account,
  onConnected,
  disabled,
}: {
  account?: ModelProviderView;
  onConnected: (id: string) => void;
  disabled?: boolean;
}) {
  const login = useWorkspaceStore((s) => s.loginChatGpt);
  const active = useRef<AbortController | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  const begin = async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setWaiting(true);
    setError("");
    try {
      const id = await login(controller.signal, account?.id);
      invalidateModelCache(id);
      if (!controller.signal.aborted) onConnected(id);
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : "登录失败，请重试。");
    } finally {
      active.current = null;
      setWaiting(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {waiting ? (
        <div role="status" className="flex items-center justify-center gap-2 text-xs">
          <Spinner />
          请在浏览器中完成授权
          <Button type="button" size="xs" variant="outline" onClick={() => active.current?.abort()}>
            取消
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          disabled={disabled}
          variant={account ? "outline" : "default"}
          size={account ? "sm" : "default"}
          onClick={() => void begin()}
        >
          <span className="truncate">{account ? "重新登录 ChatGPT" : "使用 ChatGPT 登录"}</span>
          <ExternalLinkIcon data-icon="inline-end" />
        </Button>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

export function TestStatus({ result }: { result?: ModelProviderTestResult }) {
  if (!result) return null;
  return result.ok ? (
    <div role="status" className="flex min-w-0 items-center gap-1 text-xs text-success-foreground">
      <CheckCircle2Icon className="size-3.5 shrink-0" />
      <span className="break-all">
        {result.modelId} 测试通过 · {result.latencyMs} ms
      </span>
    </div>
  ) : (
    <div role="alert" className="break-words text-xs text-destructive-foreground">
      {result.error || "测试失败，请重试。"}
    </div>
  );
}

export function ModelBindingDialog({
  settings,
  profile,
  initialId,
  initialModel,
  onClose,
  onTest,
}: {
  settings: ModelSettingsSnapshot;
  profile: ModelProfileKey;
  initialId?: string;
  initialModel?: string;
  onClose: () => void;
  onTest?: (id: string, result: ModelProviderTestResult) => void;
}) {
  const binding = settings.profiles.find((item) => item.profile === profile);
  const [id, setId] = useState(initialId ?? binding?.providerId ?? "");
  const [model, setModel] = useState(
    initialModel ?? (binding?.providerId === id ? binding.modelId : ""),
  );
  const [effort, setEffort] = useState<"" | ModelReasoningEffort>(
    binding?.providerId === id ? (binding.reasoningEffort ?? "") : "",
  );
  const [result, setResult] = useState<ModelProviderTestResult>();
  const [applyToAll, setApplyToAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const update = useWorkspaceStore((s) => s.updateModelProfile);
  const test = useWorkspaceStore((s) => s.testModelProvider);
  const provider = settings.providers.find((item) => item.id === id);
  const plan = provider?.kind === "chatgpt";
  const effortOptions = provider ? getReasoningEffortOptions(provider.kind) : [];
  const showEffort = Boolean(provider && supportsReasoningEffort(provider.kind));
  const canApply = !busy && provider?.hasSecret && Boolean(model.trim());
  const apply = async () => {
    if (!canApply) return;
    setBusy(true);
    const targets: ModelProfileKey[] = applyToAll
      ? ["lead", "worker_reasoning", "worker_coding", "utility"]
      : [profile];
    const resolvedEffort = showEffort && effort ? effort : null;
    let ok = true;
    for (const targetProfile of targets) {
      const saved = await update({
        profile: targetProfile,
        providerId: id,
        modelId: model,
        reasoningEffort: resolvedEffort,
      });
      if (!saved) ok = false;
    }
    setBusy(false);
    if (ok) {
      if (result && targets.includes("lead")) {
        useWorkspaceStore.setState({ leadVerification: result.ok ? "verified" : "failed" });
      }
      onClose();
    }
  };
  const verify = async () => {
    setBusy(true);
    const res = await test({ providerId: id, modelId: model });
    setBusy(false);
    setResult(res);
    onTest?.(id, res);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>选择{profileNames[profile]}模型</DialogTitle>
          <DialogDescription>
            {applyToAll
              ? "应用后将同时更新全部 4 项任务分工（对话、深度分析、工程师、后台归档）使用的模型。"
              : `应用后仅更改${profileNames[profile]}使用的模型，其他用途保持不变。`}
          </DialogDescription>
        </DialogHeader>
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="binding-provider">服务商</FieldLabel>
            <NativeSelect
              id="binding-provider"
              className="w-full"
              disabled={busy}
              value={id}
              onChange={(e) => {
                const nextId = e.target.value;
                setId(nextId);
                if (binding?.providerId === nextId) {
                  setModel(binding.modelId);
                  setEffort(binding.reasoningEffort ?? "");
                } else {
                  setModel("");
                  setEffort("");
                }
                setResult(undefined);
              }}
            >
              {settings.providers.map((p) => (
                <NativeSelectOption key={p.id} value={p.id} disabled={!p.hasSecret}>
                  {p.name}
                  {p.hasSecret ? "" : p.kind === "chatgpt" ? "（未登录）" : "（缺少密钥）"}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {provider && (
            <Field>
              <FieldLabel htmlFor="binding-model">模型</FieldLabel>
              <ModelIdCombobox
                key={id}
                id="binding-model"
                value={model}
                kind={provider.kind}
                providerId={id}
                baseUrl={provider.baseUrl}
                disabled={busy || !provider.hasSecret}
                className="w-full"
                placeholder={plan ? "选择账号可用的模型" : "选择或输入模型 ID"}
                onChange={(value) => {
                  setModel(value);
                  setResult(undefined);
                }}
              />
            </Field>
          )}
          {showEffort && effortOptions.length > 0 && (
            <Field>
              <FieldLabel>推理档位（思考深度）</FieldLabel>
              <div
                role="radiogroup"
                aria-label="推理档位"
                className="grid grid-cols-5 gap-1 rounded-lg bg-surface p-1 ring-1 ring-border/70"
              >
                {effortOptions.map((opt) => {
                  const active = effort === opt.value;
                  return (
                    <button
                      key={opt.value || "default"}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={busy}
                      onClick={() => setEffort(opt.value)}
                      className={cn(
                        "h-7 rounded-md px-2 text-xs font-medium transition-colors",
                        active
                          ? "bg-background text-foreground shadow-2xs ring-1 ring-border"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <FieldDescription>
                档位越高思考越深入，但响应更慢且消耗更多推理额度；普通对话推荐「默认」或「中」。
              </FieldDescription>
            </Field>
          )}
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 text-xs text-muted-foreground">
            <span>同时应用于全部 4 项任务分工</span>
            <Switch
              checked={applyToAll}
              disabled={busy}
              onCheckedChange={setApplyToAll}
              aria-label="同时应用于全部 4 项任务分工"
            />
          </label>
        </FieldGroup>
        {plan && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {profile === "utility"
              ? "启用后，后台自动归档和定时简报也会使用 ChatGPT 套餐额度，可在「用量与额度」查看剩余。"
              : "将使用 ChatGPT 套餐额度或已授权点数，可在「用量与额度」中查看剩余。"}
          </p>
        )}
        <TestStatus result={result} />
        <DialogFooter>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button size="sm" variant="outline" disabled={!canApply} onClick={verify}>
            测试连接
          </Button>
          <Button size="sm" disabled={!canApply} onClick={apply}>
            {busy && <Spinner />}
            {applyToAll ? "应用于全部任务" : `设为${profileNames[profile]}模型`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
