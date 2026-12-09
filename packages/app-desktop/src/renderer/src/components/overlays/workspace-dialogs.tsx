import type { BotExecutorKind } from "@lila/protocol";
import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { useState } from "react";
import { AppSettingsDialog } from "@/components/overlays/app-settings-dialog";
import { SpaceSearchDialog } from "@/components/overlays/space-search-dialog";
import { WhatsAppQrPanel } from "@/components/overlays/whatsapp-qr-panel";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { EXECUTOR_DISPLAY_NAMES } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

interface BotPreset {
  name: string;
  avatar: string;
  roleKey: string;
  executorKind: "pi_coding" | "builtin";
  modelProfile: "worker_coding" | "worker_reasoning";
  role: string;
  desc: string;
}

const BOT_PRESETS: BotPreset[] = [
  {
    name: "工程师",
    avatar: "工",
    roleKey: "engineer",
    executorKind: "pi_coding",
    modelProfile: "worker_coding",
    role: "代码排查与修改",
    desc: "绑定本地代码目录，异步排查问题、修改代码、跑测并提交审批",
  },
  {
    name: "事务专员",
    avatar: "事",
    roleKey: "coordinator",
    executorKind: "builtin",
    modelProfile: "worker_reasoning",
    role: "项目跟进与协调",
    desc: "整理跨系统事项、跟踪任务进度与外部客户沟通草稿",
  },
  {
    name: "调研专员",
    avatar: "研",
    roleKey: "researcher",
    executorKind: "builtin",
    modelProfile: "worker_reasoning",
    role: "资料与竞品调研",
    desc: "适合跨文档归纳、行业检索与长文结构化总结",
  },
  {
    name: "运营助理",
    avatar: "运",
    roleKey: "ops",
    executorKind: "builtin",
    modelProfile: "worker_reasoning",
    role: "内容与客户跟进",
    desc: "起草对外通知、整理客户反馈与活动复盘",
  },
];

export function WorkspaceDialogs() {
  const space = useActiveSpace();
  const activeDialog = useWorkspaceStore((s) => s.activeDialog);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setView = useWorkspaceStore((s) => s.setView);
  const addBot = useWorkspaceStore((s) => s.addBot);
  const executorStatuses = useWorkspaceStore((s) => s.executorStatuses);
  const createSpace = useWorkspaceStore((s) => s.createSpace);
  const connectWhatsApp = useWorkspaceStore((s) => s.connectWhatsApp);

  const [customSpaceName, setCustomSpaceName] = useState("");
  const [selectedPreset, setSelectedPreset] = useState<BotPreset | null>(null);
  const [customBotName, setCustomBotName] = useState("");
  const [selectedExecutor, setSelectedExecutor] =
    useState<BotExecutorKind>("builtin");

  const agyStatus = executorStatuses.find((st) => st.kind === "agy_acp");

  const close = () => {
    setActiveDialog(null);
    setSelectedPreset(null);
    setCustomBotName("");
  };

  const existingRoleKeys = new Set(
    space.bots.map((b) => b.roleKey).filter(Boolean),
  );

  const confirmAddBot = () => {
    if (!selectedPreset) return;
    const trimmed = customBotName.trim() || selectedPreset.name;
    addBot({
      ...selectedPreset,
      executorKind: selectedExecutor,
      name: trimmed,
      avatar: trimmed.slice(0, 1) || selectedPreset.avatar,
    });
    setSelectedPreset(null);
    setCustomBotName("");
  };

  return (
    <>
      <AppSettingsDialog />
      <SpaceSearchDialog key={space.id} open={activeDialog === "cmd"} />

      {/* Add Team Member Dialog */}
      <Dialog
        open={activeDialog === "add-bot"}
        onOpenChange={(open) => {
          setActiveDialog(open ? "add-bot" : null);
          if (!open) {
            setSelectedPreset(null);
            setCustomBotName("");
          }
        }}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-base">
              {selectedPreset ? `配置「${selectedPreset.name}」` : `为「${space.name}」添加成员`}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {selectedPreset
                ? "确认成员名称后即可加入当前空间，随时可在空间设置里微调。"
                : "专业成员默认静默，接到总管调度或被 @ 时在独立上下文中异步干活。"}
            </DialogDescription>
          </DialogHeader>

          {selectedPreset ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-3 rounded-xl bg-surface p-3.5">
                <Avatar size="sm" className="size-8 shrink-0">
                  <AvatarFallback className="bg-background text-sm font-semibold text-foreground ring-1 ring-border">
                    {(customBotName.trim() || selectedPreset.name).slice(0, 1)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground">
                    {selectedPreset.role}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {selectedPreset.desc}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="new-bot-name" className="text-xs">
                  成员称呼（对话时用 @{customBotName.trim() || selectedPreset.name} 呼叫）
                </Label>
                <Input
                  id="new-bot-name"
                  autoFocus
                  value={customBotName}
                  onChange={(e) => setCustomBotName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      confirmAddBot();
                    }
                  }}
                  placeholder={selectedPreset.name}
                  className="h-9 text-sm"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="new-bot-executor" className="text-xs">
                  执行引擎
                </Label>
                <NativeSelect
                  id="new-bot-executor"
                  value={selectedExecutor}
                  onChange={(e) =>
                    setSelectedExecutor(e.target.value as BotExecutorKind)
                  }
                  className="w-full bg-background text-sm"
                >
                  <NativeSelectOption value="builtin">
                    {EXECUTOR_DISPLAY_NAMES.builtin.label}
                  </NativeSelectOption>
                  <NativeSelectOption value="agy_acp">
                    {EXECUTOR_DISPLAY_NAMES.agy_acp.label}
                    {agyStatus?.available ? " · 已就绪" : ""}
                  </NativeSelectOption>
                  <NativeSelectOption value="pi_coding">
                    {EXECUTOR_DISPLAY_NAMES.pi_coding.label}
                  </NativeSelectOption>
                  <NativeSelectOption value="codex_app_server">
                    {EXECUTOR_DISPLAY_NAMES.codex_app_server.label}
                  </NativeSelectOption>
                </NativeSelect>
                {selectedExecutor === "agy_acp" && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {agyStatus && !agyStatus.available
                      ? agyStatus.reason ||
                        "未检测到已登录的本机 agy CLI，请在终端执行 agy acp --login。"
                      : "将复用本机 Antigravity CLI 沙箱执行，并自动挂载当前空间的只读记忆与动态查询能力。"}
                  </p>
                )}
              </div>

              <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => {
                    setSelectedPreset(null);
                    setCustomBotName("");
                  }}
                >
                  <ArrowLeftIcon className="size-3.5" />
                  <span>返回选择</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={confirmAddBot}
                >
                  确认添加
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {BOT_PRESETS.map((tpl) => {
                const alreadyAdded = existingRoleKeys.has(tpl.roleKey);
                return (
                  <button
                    key={tpl.roleKey}
                    type="button"
                    onClick={() => {
                      setSelectedPreset(tpl);
                      setSelectedExecutor(tpl.executorKind);
                      setCustomBotName(
                        alreadyAdded ? `${tpl.name} 2` : tpl.name,
                      );
                    }}
                    className={cn(
                      "flex flex-col gap-1 rounded-xl bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-accent",
                      alreadyAdded && "opacity-75",
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <Avatar size="sm" className="size-6">
                        <AvatarFallback className="bg-background text-xs font-semibold text-foreground ring-1 ring-border">
                          {tpl.avatar}
                        </AvatarFallback>
                      </Avatar>
                      <span className="text-sm font-semibold text-foreground">
                        {tpl.name}
                      </span>
                      {alreadyAdded ? (
                        <Badge
                          variant="secondary"
                          className="ml-auto h-5 gap-1 rounded-md bg-success/10 px-1.5 text-xs font-medium text-success-foreground"
                        >
                          <CheckIcon className="size-3" />
                          <span>已添加</span>
                        </Badge>
                      ) : (
                        <span className="ml-auto text-xs text-muted-foreground">
                          {tpl.role}
                        </span>
                      )}
                    </div>
                    <div className="pl-8 text-xs leading-relaxed text-muted-foreground">
                      {tpl.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* New Space Dialog */}
      <Dialog
        open={activeDialog === "new-space"}
        onOpenChange={(open) => {
          setActiveDialog(open ? "new-space" : null);
          if (!open) setCustomSpaceName("");
        }}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-base">新建空间</DialogTitle>
            <DialogDescription className="text-xs">
              按上下文边界划分：耦合项目放一起，需保密或隔离的领域再新建空间。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <div className="flex gap-2 pb-1">
              <Input
                value={customSpaceName}
                onChange={(e) => setCustomSpaceName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && customSpaceName.trim()) {
                    e.preventDefault();
                    createSpace(customSpaceName.trim(), "work-default");
                    setCustomSpaceName("");
                  }
                }}
                placeholder="输入自定义空间名称…"
                className="h-9 flex-1 text-sm"
              />
              <Button
                size="sm"
                disabled={!customSpaceName.trim()}
                className="h-9 rounded-lg px-3.5 text-xs"
                onClick={() => {
                  if (!customSpaceName.trim()) return;
                  createSpace(customSpaceName.trim(), "work-default");
                  setCustomSpaceName("");
                }}
              >
                创建
              </Button>
            </div>

            <div className="text-xs font-medium text-muted-foreground">
              或从内置模板快速创建
            </div>

            <button
              type="button"
              onClick={() => createSpace("个人", "personal")}
              className="flex flex-col gap-0.5 rounded-xl bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-accent"
            >
              <div className="text-sm font-semibold text-foreground">
                个人
              </div>
              <div className="text-xs text-muted-foreground">
                个人生活、学习笔记与私密事务，与工作空间彻底隔离
              </div>
            </button>

            <button
              type="button"
              onClick={() => createSpace("客户交付", "client-delivery")}
              className="flex flex-col gap-0.5 rounded-xl bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-accent"
            >
              <div className="text-sm font-semibold text-foreground">
                客户交付
              </div>
              <div className="text-xs text-muted-foreground">
                预设 Lila + 事务专员，隔离外部客户沟通与邮件边界
              </div>
            </button>

            <button
              type="button"
              onClick={() => createSpace("技术攻坚", "deep-tech")}
              className="flex flex-col gap-0.5 rounded-xl bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-accent"
            >
              <div className="text-sm font-semibold text-foreground">
                技术攻坚
              </div>
              <div className="text-xs text-muted-foreground">
                免打扰模式，预设 Lila + 工程师，聚焦单仓库改造
              </div>
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* WhatsApp QR Reconnect Dialog */}
      <Dialog
        open={activeDialog === "qr"}
        onOpenChange={(open) => setActiveDialog(open ? "qr" : null)}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-base">连接个人 WhatsApp</DialogTitle>
            <DialogDescription className="text-xs">
              打开手机 WhatsApp → 已关联设备 → 关联新设备，扫描下方二维码。会话仅保存在本机，发信前均需你确认。
            </DialogDescription>
          </DialogHeader>

          <WhatsAppQrPanel
            active={activeDialog === "qr"}
            onGoToScopes={() => {
              close();
              setView("scopes");
            }}
          />

          <DialogFooter className="gap-2">
            {coreStatus === "connected" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void connectWhatsApp(true)}
              >
                重新扫码
              </Button>
            )}
            <Button size="sm" onClick={close}>
              完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
