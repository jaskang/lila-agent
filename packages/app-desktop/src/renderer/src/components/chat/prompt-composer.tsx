import { useEffect, useRef } from "react";
import { ArrowUpIcon, Code2Icon, RotateCcwIcon, SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { useWorkspaceStore } from "@/store/workspace-store";

const SUGGESTIONS = [
  {
    label: "立即汇总未读",
    fill: "汇总最近 2 小时 WhatsApp 和 Asana 的最新动态",
    icon: RotateCcwIcon,
  },
  {
    label: "@工程师",
    fill: "@工程师 检查数据看板导出接口的性能瓶颈并给出方案",
    icon: Code2Icon,
  },
  {
    label: "回溯历史记忆",
    fill: "帮我查一下上周和陈总确认的商城上线底线日期",
    icon: SearchIcon,
  },
];

export function PromptComposer() {
  const composerText = useWorkspaceStore((s) => s.composerText);
  const composerFocusNonce = useWorkspaceStore((s) => s.composerFocusNonce);
  const setComposerText = useWorkspaceStore((s) => s.setComposerText);
  const fillComposer = useWorkspaceStore((s) => s.fillComposer);
  const sendMessage = useWorkspaceStore((s) => s.sendMessage);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (composerFocusNonce > 0) {
      textareaRef.current?.focus();
    }
  }, [composerFocusNonce]);

  return (
    <div className="shrink-0 px-6 pt-2.5 pb-4">
      <div className="mx-auto max-w-[700px]">
        <InputGroup className="lila-composer-ring h-auto flex-col items-stretch rounded-[14px] border-0 bg-transparent dark:bg-transparent has-[[data-slot=input-group-control]:focus-visible]:ring-0">
          <InputGroupTextarea
            ref={textareaRef}
            rows={1}
            value={composerText}
            onChange={(e) => setComposerText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder="和 Lila 对话，或 @成员 交代任务…"
            className="min-h-[44px] max-h-[132px] px-3.5 pt-3 pb-1.5 text-sm leading-relaxed placeholder:text-muted-foreground"
          />

          <InputGroupAddon
            align="block-end"
            className="w-full cursor-default justify-between gap-2 px-2.5 pt-1 pb-2"
          >
            <div className="flex flex-wrap items-center gap-0.5">
              {SUGGESTIONS.map((item) => {
                const Icon = item.icon;
                return (
                  <Button
                    key={item.label}
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-[26px] gap-1.5 rounded-[7px] px-2 text-xs font-normal text-muted-foreground hover:bg-accent hover:text-foreground"
                    onClick={() => fillComposer(item.fill)}
                  >
                    <Icon className="size-3.5" />
                    <span>{item.label}</span>
                  </Button>
                );
              })}
            </div>

            <Button
              type="button"
              size="icon-sm"
              className="size-7 shrink-0 rounded-lg"
              onClick={sendMessage}
              aria-label="发送消息"
            >
              <ArrowUpIcon className="size-3.5" />
            </Button>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </div>
  );
}
