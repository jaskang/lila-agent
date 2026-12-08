import { useEffect, useRef } from "react";
import {
  ArrowUpIcon,
  AtSignIcon,
  KeyRoundIcon,
  PlugIcon,
  RotateCcwIcon,
  SearchIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { selectLeadProvider, useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

export function PromptComposer() {
  const space = useActiveSpace();
  const composerText = useWorkspaceStore((s) => s.draftsBySpace[s.activeSpaceId] ?? "");
  const sending = useWorkspaceStore((s) => s.sendingBySpace[s.activeSpaceId] ?? false);
  const composerFocusNonce = useWorkspaceStore((s) => s.composerFocusNonce);
  const setComposerText = useWorkspaceStore((s) => s.setComposerText);
  const fillComposer = useWorkspaceStore((s) => s.fillComposer);
  const mentionMember = useWorkspaceStore((s) => s.mentionMember);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setView = useWorkspaceStore((s) => s.setView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const hasSettings = useWorkspaceStore((s) => s.modelSettings !== null);
  const leadProvider = useWorkspaceStore(selectLeadProvider);
  const sendMessage = useWorkspaceStore((s) => s.sendMessage);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const hasDraft = composerText.trim().length > 0;
  const needsModel = hasSettings && !leadProvider?.hasSecret;
  const hasExternalScope = space.scopes.some((scope) => scope.enabled && scope.icon !== "folder");
  const engineer = space.bots.find((bot) => bot.roleKey === "engineer");

  useEffect(() => {
    if (composerFocusNonce > 0) {
      textareaRef.current?.focus();
    }
  }, [composerFocusNonce]);

  return (
    <div className="shrink-0 px-6 pt-2.5 pb-4">
      <div className="mx-auto max-w-[700px]">
        <InputGroup className="lila-composer-ring h-auto flex-col items-stretch rounded-2xl border-0 bg-card has-[[data-slot=input-group-control]:focus-visible]:ring-0">
          <InputGroupTextarea
            ref={textareaRef}
            rows={1}
            value={composerText}
            onChange={(e) => setComposerText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                sendMessage();
              }
            }}
            aria-label="消息"
            aria-describedby={needsModel ? "composer-model-status" : undefined}
            aria-keyshortcuts="Enter"
            placeholder="和 Lila 对话，或 @成员 交代任务…"
            className="min-h-[44px] max-h-[132px] px-3.5 pt-3 pb-1.5 text-sm leading-relaxed placeholder:text-muted-foreground/75"
          />

          <InputGroupAddon
            align="block-end"
            className="w-full cursor-default justify-between gap-2 px-2.5 pt-1 pb-2"
          >
            {needsModel ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => openAppSettings("models")}
                >
                  <KeyRoundIcon data-icon="inline-start" />
                  配置对话模型
                </Button>
                <span id="composer-model-status" className="text-xs text-muted-foreground">
                  {leadProvider ? `${leadProvider.name} 需要 API Key` : "请选择对话使用的服务商"}
                </span>
              </div>
            ) : hasDraft ? (
              <span className="pl-1 text-xs text-muted-foreground">
                Enter 发送 · Shift + Enter 换行
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-0.5">
                {hasExternalScope ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="font-normal text-muted-foreground"
                    onClick={() => fillComposer("帮我汇总当前空间最近的外部动态")}
                  >
                    <RotateCcwIcon data-icon="inline-start" />
                    汇总近期动态
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="font-normal text-muted-foreground"
                    onClick={() => setView("scopes")}
                  >
                    <PlugIcon data-icon="inline-start" />
                    管理数据源
                  </Button>
                )}
                {engineer && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="font-normal text-muted-foreground"
                    onClick={() => mentionMember(engineer.name)}
                  >
                    <AtSignIcon data-icon="inline-start" />
                    {engineer.name}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="font-normal text-muted-foreground"
                  onClick={() => setActiveDialog("cmd")}
                >
                  <SearchIcon data-icon="inline-start" />
                  搜索空间
                </Button>
              </div>
            )}

            <Button
              type="button"
              size="icon-sm"
              className="size-7 shrink-0 rounded-lg"
              onClick={sendMessage}
              disabled={!hasDraft || sending || needsModel}
              aria-label={sending ? "正在发送消息" : "发送消息"}
            >
              {sending ? <Spinner /> : <ArrowUpIcon />}
            </Button>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </div>
  );
}
