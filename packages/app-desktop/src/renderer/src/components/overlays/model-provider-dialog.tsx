import type { ModelProviderKind, ModelProviderTestResult, ModelProviderView } from "@lila/protocol";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { openModelLink, QUICK_PROVIDERS } from "@/lib/model-presets";
import { useWorkspaceStore } from "@/store/workspace-store";
import { ChatGptLogin, TestStatus } from "./model-binding-dialog";
import { invalidateModelCache, ModelIdCombobox } from "./model-id-combobox";
import { PasswordInput } from "./password-input";

export function ModelProviderDialog({
  provider,
  defaultModel,
  onClose,
  onConnected,
  onSaved,
}: {
  provider?: ModelProviderView;
  defaultModel?: string;
  onClose: () => void;
  onConnected: (id: string) => void;
  onSaved: (id: string, result?: ModelProviderTestResult) => void;
}) {
  const [kind, setKind] = useState<ModelProviderKind | "">(provider?.kind ?? "");
  const [name, setName] = useState(provider?.name ?? "");
  const [url, setUrl] = useState(provider?.baseUrl ?? "");
  const [apiKey, setKey] = useState("");
  const [model, setModel] = useState(defaultModel ?? "");
  const [result, setResult] = useState<ModelProviderTestResult>();
  const [busy, setBusy] = useState<"save" | "test" | "apply">();
  const [savedId, setSavedId] = useState(provider?.id);
  const save = useWorkspaceStore((s) => s.upsertModelProvider);
  const verify = useWorkspaceStore((s) => s.testModelProvider);
  const update = useWorkspaceStore((s) => s.updateModelProfile);
  const preset = QUICK_PROVIDERS.find((item) => item.kind === kind);
  const custom = kind === "openai_compatible";
  const changed = provider && (provider.baseUrl ?? "") !== url.trim();
  const keepKey = provider?.hasSecret && !changed;
  const validUrl = !url.trim()
    ? !custom
    : URL.canParse(url.trim()) && /^https?:\/\//i.test(url.trim());
  const valid = Boolean(kind && name.trim() && validUrl && (apiKey.trim() || keepKey));
  const select = (value: string) => {
    const next = QUICK_PROVIDERS.find((p) => p.kind === value);
    setKind(next?.kind ?? "");
    setName(next?.name ?? "");
    setUrl(next?.kind === "openai_compatible" ? "" : (next?.baseUrl ?? ""));
    setKey("");
    setResult(undefined);
    setModel("");
  };
  const run = async (action: "test" | "save" | "apply") => {
    if (!kind || !valid || busy) return;
    setBusy(action);
    const params = {
      name: name.trim(),
      kind,
      baseUrl: url.trim() || undefined,
      apiKey: apiKey.trim() || undefined,
    };
    if (action === "test") {
      const res = await verify({
        ...params,
        providerId: changed ? undefined : savedId,
        modelId: model || undefined,
      });
      setResult(res);
      if (res.ok && res.modelId) setModel(res.modelId);
      setBusy(undefined);
      return;
    }
    const id = await save({ ...params, id: savedId });
    if (id) {
      setSavedId(id);
      invalidateModelCache(id);
      onSaved(id, result);
      if (
        action === "apply" &&
        !(await update({ profile: "lead", providerId: id, modelId: model }))
      ) {
        setBusy(undefined);
        return;
      }
      const current = useWorkspaceStore
        .getState()
        .modelSettings?.profiles.find((p) => p.profile === "lead");
      if (result && current?.providerId === id && current.modelId === result.modelId) {
        useWorkspaceStore.setState({ leadVerification: result.ok ? "verified" : "failed" });
      }
      onClose();
    }
    setBusy(undefined);
  };
  if (provider?.kind === "chatgpt")
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重新授权 ChatGPT</DialogTitle>
            <DialogDescription>{provider.name}</DialogDescription>
          </DialogHeader>
          <ChatGptLogin account={provider} onConnected={onConnected} />
        </DialogContent>
      </Dialog>
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{provider ? "编辑服务商" : "新增模型服务商"}</DialogTitle>
          <DialogDescription>
            {kind
              ? "密钥加密保存在本机。选择「仅保存配置」会保留当前模型选择。"
              : "授权使用 ChatGPT 套餐，或使用服务商提供的 API Key。"}
          </DialogDescription>
        </DialogHeader>
        {!kind && <ChatGptLogin onConnected={onConnected} />}
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="provider-kind">{kind ? "服务商" : "使用 API Key"}</FieldLabel>
            <NativeSelect
              className="w-full"
              id="provider-kind"
              disabled={Boolean(provider || busy || savedId)}
              value={kind}
              onChange={(e) => select(e.target.value)}
            >
              {!provider && <NativeSelectOption value="">选择服务商</NativeSelectOption>}
              {QUICK_PROVIDERS.map((p) => (
                <NativeSelectOption key={p.kind} value={p.kind}>
                  {p.kind === "openai_compatible" ? "自定义网关（兼容 OpenAI）" : p.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {kind && (
            <>
              <details open={custom || Boolean(provider) || undefined}>
                <summary className="cursor-pointer text-xs text-muted-foreground">
                  显示名称与接口地址
                </summary>
                <FieldGroup className="mt-3 gap-3">
                  <Field>
                    <FieldLabel htmlFor="provider-name">显示名称</FieldLabel>
                    <Input
                      id="provider-name"
                      value={name}
                      disabled={Boolean(busy)}
                      maxLength={80}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </Field>
                  <Field data-invalid={!validUrl}>
                    <FieldLabel htmlFor="provider-base-url">
                      接口地址{custom ? "（必填）" : "（可选）"}
                    </FieldLabel>
                    <Input
                      id="provider-base-url"
                      value={url}
                      disabled={Boolean(busy)}
                      aria-invalid={!validUrl}
                      placeholder={custom ? "https://example.com/v1" : "使用官方默认地址"}
                      onChange={(e) => {
                        setUrl(e.target.value);
                        setModel("");
                        setResult(undefined);
                      }}
                    />
                    {!validUrl ? (
                      <FieldError>请填写完整的 HTTP 或 HTTPS 地址。</FieldError>
                    ) : changed && provider?.hasSecret ? (
                      <FieldDescription>已更改接口地址，出于安全原因请重新填写 API Key。</FieldDescription>
                    ) : (
                      <FieldDescription>修改已保存服务商的地址后需重新填写密钥。</FieldDescription>
                    )}
                  </Field>
                </FieldGroup>
              </details>
              <Field>
                <div className="flex items-center justify-between">
                  <FieldLabel htmlFor="provider-api-key">API Key</FieldLabel>
                  {preset?.keyConsoleUrl && preset.baseUrl === url.trim() && (
                    <Button
                      variant="link"
                      size="xs"
                      onClick={() => openModelLink(preset.keyConsoleUrl!)}
                    >
                      获取 API Key
                    </Button>
                  )}
                </div>
                <PasswordInput
                  key={kind}
                  id="provider-api-key"
                  autoComplete="off"
                  disabled={Boolean(busy)}
                  value={apiKey}
                  placeholder={keepKey ? "留空保留现有密钥" : preset?.placeholder}
                  onChange={(e) => {
                    setKey(e.target.value);
                    setResult(undefined);
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="provider-test-model">模型</FieldLabel>
                <ModelIdCombobox
                  id="provider-test-model"
                  kind={kind}
                  value={model}
                  baseUrl={url}
                  disabled={Boolean(busy) || !valid}
                  apiKey={apiKey}
                  providerId={changed ? undefined : savedId}
                  onChange={(next) => {
                    setModel(next);
                    setResult(undefined);
                  }}
                  className="w-full"
                />
              </Field>
            </>
          )}
        </FieldGroup>
        <TestStatus result={result} />
        {kind && (
          <DialogFooter className="flex-wrap">
            <Button
              variant="outline"
              size="sm"
              disabled={!valid || Boolean(busy)}
              onClick={() => run("test")}
            >
              {busy === "test" && <Spinner />}测试连接
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!valid || Boolean(busy)}
              onClick={() => run("save")}
            >
              {busy === "save" && <Spinner />}仅保存配置
            </Button>
            <Button
              size="sm"
              disabled={!valid || !model || Boolean(busy)}
              onClick={() => run("apply")}
            >
              {busy === "apply" && <Spinner />}保存并设为对话模型
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
