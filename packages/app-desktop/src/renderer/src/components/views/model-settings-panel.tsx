import type {
  ModelProfileKey,
  ModelProviderTestResult,
  ModelProviderView,
  ModelSettingsSnapshot,
} from "@lila/protocol";
import { ChevronDownIcon, ChevronRightIcon, EllipsisIcon } from "lucide-react";
import { useState } from "react";
import { ChatGptQuotaPanel } from "@/components/overlays/chatgpt-quota";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { useWorkspaceStore } from "@/store/workspace-store";

export function ModelSettingsPanel({
  settings,
  adding,
  onAdded,
}: {
  settings: ModelSettingsSnapshot;
  adding: boolean;
  onAdded: () => void;
}) {
  const test = useWorkspaceStore((s) => s.testModelProvider);
  const logout = useWorkspaceStore((s) => s.logoutChatGpt);
  const remove = useWorkspaceStore((s) => s.deleteModelProvider);
  const verification = useWorkspaceStore((s) => s.leadVerification);
  const [expanded, setExpanded] = useState(false);
  const [edit, setEdit] = useState<ModelProviderView>();
  const [confirm, setConfirm] = useState<ModelProviderView>();
  const [binding, setBinding] = useState<{
    profile: ModelProfileKey;
    initialId?: string;
    initialModel?: string;
  }>();
  const [busy, setBusy] = useState<string>();
  const [results, setResults] = useState<Record<string, ModelProviderTestResult | undefined>>({});
  const { providers, profiles } = settings;
  const lead = profiles.find((p) => p.profile === "lead");
  const current = providers.find((p) => p.id === lead?.providerId);
  const others = profiles.filter((p) => p !== lead);
  const missing = others.filter(
    (item) => !providers.find((p) => p.id === item.providerId)?.hasSecret,
  );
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
  return (
    <>
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">当前对话模型</h3>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3.5">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-semibold" title={lead?.modelId}>
                {lead?.modelId || "未选择模型"}
              </span>
              <Badge variant="secondary">
                {!current?.hasSecret
                  ? current?.kind === "chatgpt"
                    ? "请重新登录"
                    : "缺少 API Key"
                  : verification === "verified"
                    ? "已验证"
                    : verification === "failed"
                      ? "验证失败"
                      : "未验证"}
              </Badge>
            </div>
            <span className="truncate text-xs text-muted-foreground" title={current?.name}>
              {current?.name ?? "未选择服务商"}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={!providers.some((p) => p.hasSecret)}
            onClick={() => change("lead")}
          >
            更换模型
          </Button>
          {current?.kind === "chatgpt" && current.hasSecret && (
            <>
              <Separator />
              <ChatGptQuotaPanel key={current.id} providerId={current.id} />
            </>
          )}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">模型服务商</h3>
        <div className="divide-y divide-border rounded-xl border">
          {providers.map((p) => {
            const plan = p.kind === "chatgpt";
            const label = plan
              ? p.hasSecret
                ? "已授权"
                : "已退出"
              : !p.hasSecret
                ? "缺少密钥"
                : p.secretSource === "env"
                  ? "环境变量"
                  : "密钥已保存";
            const used = profiles.filter((item) => item.providerId === p.id);
            const testResult = results[p.id];
            return (
              <div key={p.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 basis-44 flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium" title={p.name}>
                        {p.name}
                      </span>
                      <Badge variant="secondary">{label}</Badge>
                    </div>
                    <div className="truncate text-xs text-muted-foreground" title={p.baseUrl}>
                      {plan ? "ChatGPT 套餐" : p.baseUrl || "官方接口"}
                      {used.length > 0 &&
                        " · " + used.map((item) => profileNames[item.profile]).join("、")}
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {plan && p.hasSecret && current?.id !== p.id && (
                      <Popover>
                        <PopoverTrigger render={<Button type="button" size="sm" variant="ghost" />}>
                          查看额度
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-88 max-w-[calc(100vw-2rem)] p-4">
                          <PopoverTitle className="truncate" title={p.name}>
                            {p.name}
                          </PopoverTitle>
                          <ChatGptQuotaPanel providerId={p.id} />
                        </PopoverContent>
                      </Popover>
                    )}
                    {p.hasSecret ? (
                      <>
                        {current?.id !== p.id && (
                          <Button
                            size="sm"
                            variant={current?.hasSecret ? "ghost" : "default"}
                            onClick={() => change("lead", p)}
                          >
                            用于对话
                          </Button>
                        )}
                        {(!plan || used.length > 0) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => verify(p.id)}
                            disabled={Boolean(busy)}
                            title={plan ? "测试会使用 ChatGPT 套餐额度" : undefined}
                          >
                            {busy === p.id && <Spinner />}测试连接
                          </Button>
                        )}
                      </>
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
                          {!plan && (
                            <DropdownMenuItem onClick={() => setEdit(p)}>编辑配置</DropdownMenuItem>
                          )}
                          {plan && p.hasSecret && (
                            <DropdownMenuItem onClick={() => setEdit(p)}>重新授权</DropdownMenuItem>
                          )}
                          {((plan && p.hasSecret) || providers.length > 1) && (
                            <DropdownMenuItem variant="destructive" onClick={() => setConfirm(p)}>
                              {plan && p.hasSecret ? "退出账号" : "移除服务商"}
                            </DropdownMenuItem>
                          )}
                          {plan && !p.hasSecret && providers.length === 1 && (
                            <DropdownMenuItem disabled>至少保留一个服务商</DropdownMenuItem>
                          )}
                        </DropdownMenuGroup>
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
      <section className="flex flex-col gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex items-center justify-between gap-2 rounded-xl bg-surface px-4 py-3 text-left transition-colors hover:bg-muted"
        >
          <span className="flex flex-col gap-1">
            <span className="text-sm font-medium">其他任务的模型</span>
            <span className="text-xs text-muted-foreground">
              {missing.length
                ? `${missing.length} 项需要配置 · ${missing.map((p) => profileNames[p.profile]).join("、")}`
                : others.every(
                      (p) => p.providerId === lead?.providerId && p.modelId === lead?.modelId,
                    )
                  ? "目前全部使用与对话相同的模型"
                  : "按任务分别选择模型"}
            </span>
          </span>
          {expanded ? (
            <ChevronDownIcon className="size-4" />
          ) : (
            <ChevronRightIcon className="size-4" />
          )}
        </button>
        {expanded &&
          others.map((item) => {
            const provider = providers.find((p) => p.id === item.providerId);
            return (
              <div className="flex items-center justify-between gap-3 px-4 py-2" key={item.profile}>
                <div className="min-w-0">
                  <div className="text-sm font-medium">{profileNames[item.profile]}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {provider?.name} · {item.modelId}
                    {!provider?.hasSecret && " · 未连接"}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => change(item.profile)}
                  disabled={!providers.some((p) => p.hasSecret)}
                >
                  更换模型
                </Button>
              </div>
            );
          })}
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
