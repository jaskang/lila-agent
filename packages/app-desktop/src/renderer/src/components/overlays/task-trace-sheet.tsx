import { useState } from "react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/store/workspace-store";

const DIFF_LINES: {
  variant?: "added" | "removed";
  text: string;
}[] = [
  { text: "export async function refreshSession(token: string) {" },
  { variant: "removed", text: "  if (isRefreshing) return null;" },
  { variant: "added", text: "  if (inflightRefresh) return inflightRefresh;" },
  { variant: "added", text: "  inflightRefresh = requestNewToken(token)" },
  { variant: "added", text: "    .finally(() => { inflightRefresh = null; });" },
  { text: "  const next = await inflightRefresh;" },
  { variant: "removed", text: '  cache.set("session", next, 300);' },
  { variant: "added", text: '  cache.set("session", next, next.expiresIn - 60);' },
  { text: "  return next;" },
  { text: "}" },
];

const DIFF_COPY_TEXT = DIFF_LINES.map((l) =>
  l.variant === "added"
    ? `+ ${l.text}`
    : l.variant === "removed"
      ? `- ${l.text}`
      : `  ${l.text}`,
).join("\n");

export function TaskTraceSheet() {
  const open = useWorkspaceStore((s) => s.sheetOpen);
  const steps = useWorkspaceStore((s) => s.drawerSteps);
  const setSheetOpen = useWorkspaceStore((s) => s.setSheetOpen);
  const addSteerStep = useWorkspaceStore((s) => s.addSteerStep);

  const [steerText, setSteerText] = useState("");

  const submitSteer = () => {
    if (!steerText.trim()) return;
    addSteerStep(steerText);
    setSteerText("");
  };

  return (
    <Sheet open={open} onOpenChange={setSheetOpen}>
      <SheetContent
        side="right"
        className="w-full gap-0 bg-popover p-0 sm:max-w-[520px]"
      >
        <SheetHeader className="gap-1 px-5 py-4 shadow-[inset_0_-1px_0_var(--border)]">
          <div className="flex items-center gap-2 pr-8">
            <Avatar size="sm" className="size-[22px]">
              <AvatarFallback className="bg-muted text-[11px] font-semibold text-foreground">
                工
              </AvatarFallback>
            </Avatar>
            <SheetTitle className="text-sm font-semibold">
              修复商城登录态刷新超时 Bug
            </SheetTitle>
          </div>
          <SheetDescription className="select-text text-xs text-muted-foreground">
            工程师 · ~/code/commerce-app
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
          {/* Execution Steps */}
          <div className="flex flex-col gap-2.5">
            <div className="text-xs font-semibold text-muted-foreground">
              执行轨迹
            </div>
            <div className="flex flex-col gap-2">
              {steps.map((step, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2.5 text-[13px] leading-[1.55]"
                >
                  <StatusDot
                    tone={step.done ? "success" : "warning"}
                    className="mt-[7px]"
                  />
                  <span
                    className={cn(
                      "select-text",
                      step.done
                        ? "font-normal text-muted-foreground"
                        : "font-medium text-foreground",
                    )}
                  >
                    {step.text}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Code Diff powered by shadcn CodeBlock */}
          <div className="flex flex-col gap-2.5">
            <div className="text-xs font-semibold text-muted-foreground">
              代码变更
            </div>
            <CodeBlock
              size="sm"
              className="rounded-lg bg-background"
            >
              <CodeBlockHeader className="bg-surface px-3 py-2">
                <CodeBlockTitle className="font-mono text-[11.5px] font-normal text-muted-foreground">
                  src/auth/token-refresh.ts
                </CodeBlockTitle>
                <span className="ml-auto inline-flex items-center gap-1.5 text-[11.5px] font-medium tabular-nums">
                  <span className="text-success-foreground">+4</span>
                  <span className="text-destructive-foreground">-2</span>
                </span>
                <CodeBlockActions className="static m-0 opacity-100">
                  <CodeBlockCopyButton value={DIFF_COPY_TEXT} />
                </CodeBlockActions>
              </CodeBlockHeader>
              <CodeBlockContent className="py-2 text-xs leading-relaxed">
                {DIFF_LINES.map((line, idx) => (
                  <CodeBlockLine key={idx} variant={line.variant ?? "default"}>
                    {line.text}
                  </CodeBlockLine>
                ))}
              </CodeBlockContent>
            </CodeBlock>
          </div>
        </div>

        <SheetFooter className="flex-row items-center gap-2 bg-surface px-4 py-3 shadow-[inset_0_1px_0_var(--border)]">
          <Input
            value={steerText}
            onChange={(e) => setSteerText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submitSteer();
              }
            }}
            placeholder="给工程师补充要求…"
            className="h-8 flex-1 rounded-lg bg-background text-[13px]"
          />
          <Button
            size="sm"
            className="h-8 rounded-lg px-3 text-xs"
            onClick={submitSteer}
          >
            发送
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
