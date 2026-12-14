import type { BotExecutorKind } from "@lila/protocol";
import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { useState } from "react";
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

interface SpaceTemplateOption {
  id: string;
  defaultName: string;
  label: string;
  desc: string;
  defaultsMeta: string;
}

const SPACE_TEMPLATE_OPTIONS: SpaceTemplateOption[] = [
  {
    id: "work-default",
    defaultName: "工作项目",
    label: "通用工作",
    desc: "适合综合项目协作、外部信息跟进与日常助理工作",
    defaultsMeta: "成员：Lila · 主题：日常通用",
  },
  {
    id: "client-delivery",
    defaultName: "客户交付",
    label: "客户交付",
    desc: "聚焦客户需求跟进、排期同步与对外沟通边界",
    defaultsMeta: "成员：Lila + 事务专员 · 主题：需求跟进、交付排期",
  },
  {
    id: "deep-tech",
    defaultName: "技术攻坚",
    label: "技术攻坚",
    desc: "聚焦代码仓库改造、架构排查与测试验证",
    defaultsMeta: "成员：Lila + 工程师 · 主题：架构改造、缺陷排查",
  },
  {
    id: "personal",
    defaultName: "个人",
    label: "个人生活",
    desc: "个人行程、阅读笔记与私密事务，与工作空间彻底隔离",
    defaultsMeta: "成员：Lila · 主题：日常事务、学习与笔记",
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
  const [selectedSpaceTemplate, setSelectedSpaceTemplate] =
    useState<string>("work-default");
  const [selectedPreset, setSelectedPreset] = useState<BotPreset | null>(null);
  const [customBotName, setCustomBotName] = useState("");
  const [selectedExecutor, setSelectedExecutor] =
    useState<BotExecutorKind>("builtin");

  const unavailable = executorStatuses.find((st) => st.kind === selectedExecutor && !st.available);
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
                ? "确认称呼后即可加入当前空间，之后可以在空间设置中调整执行引擎。"
                : "在对话中 @ 成员即可在后台异步处理任务。"}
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

              <details className="text-xs" open={unavailable ? true : undefined}>
                <summary className="cursor-pointer text-muted-foreground">
                  执行引擎 · {EXECUTOR_DISPLAY_NAMES[selectedExecutor].label}
                </summary>
                <div className="mt-2 flex flex-col gap-1.5">
                  <Label htmlFor="new-bot-executor" className="text-xs">
                    执行引擎
                  </Label>
                  <NativeSelect
                    id="new-bot-executor"
                    value={selectedExecutor}
                    onChange={(e) => setSelectedExecutor(e.target.value as BotExecutorKind)}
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
                  {unavailable && (
                    <div className="flex flex-wrap items-center gap-2 text-warning-foreground">
                      {unavailable.reason || "当前引擎不可用"}
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => setSelectedExecutor("builtin")}
                      >
                        改用内置引擎
                      </Button>
                    </div>
                  )}
                  {!unavailable && selectedExecutor === "agy_acp" && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      将复用本机 Antigravity CLI
                      沙箱执行，并自动挂载当前空间的只读记忆与动态查询能力。
                    </p>
                  )}
                </div>
              </details>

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
          if (!open) {
            setCustomSpaceName("");
            setSelectedSpaceTemplate("work-default");
          }
        }}
      >
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle className="text-base">新建空间</DialogTitle>
            <DialogDescription className="text-xs">
              为不同项目或个人事务建独立空间，可先选模板并自由命名。
            </DialogDescription>
          </DialogHeader>

          {(() => {
            const activeTemplate =
              SPACE_TEMPLATE_OPTIONS.find((t) => t.id === selectedSpaceTemplate) ??
              SPACE_TEMPLATE_OPTIONS[0]!;
            const resolvedName = customSpaceName.trim() || activeTemplate.defaultName;
            const handleCreateSpace = () => {
              if (!resolvedName) return;
              createSpace(resolvedName, activeTemplate.id);
              setCustomSpaceName("");
              setSelectedSpaceTemplate("work-default");
            };
            const isDefaultTemplateName = (val: string) =>
              !val.trim() ||
              SPACE_TEMPLATE_OPTIONS.some((t) => t.defaultName === val.trim());

            return (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="new-space-name" className="text-xs">
                    空间名称
                  </Label>
                  <Input
                    id="new-space-name"
                    autoFocus
                    value={customSpaceName}
                    onChange={(e) => setCustomSpaceName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing && resolvedName) {
                        e.preventDefault();
                        handleCreateSpace();
                      }
                    }}
                    placeholder={`输入空间名称（留空则使用「${activeTemplate.defaultName}」）`}
                    className="h-9 text-sm"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="text-xs font-medium text-muted-foreground">
                    选择预设模板（包含初始成员与主题）
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {SPACE_TEMPLATE_OPTIONS.map((tpl) => {
                      const selected = tpl.id === selectedSpaceTemplate;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            setSelectedSpaceTemplate(tpl.id);
                            if (isDefaultTemplateName(customSpaceName)) {
                              setCustomSpaceName(tpl.defaultName);
                            }
                          }}
                          className={cn(
                            "flex items-start justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-left transition-colors",
                            selected
                              ? "bg-accent/70 ring-1 ring-ring"
                              : "bg-surface hover:bg-accent/40",
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-foreground">
                              {tpl.label}
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {tpl.desc}
                            </div>
                            <div className="mt-1 text-[11px] text-muted-foreground/85">
                              {tpl.defaultsMeta}
                            </div>
                          </div>
                          {selected && (
                            <CheckIcon className="mt-0.5 size-4 shrink-0 text-foreground" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <DialogFooter className="pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setActiveDialog(null)}
                  >
                    取消
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!resolvedName}
                    onClick={handleCreateSpace}
                  >
                    创建「{resolvedName}」
                  </Button>
                </DialogFooter>
              </div>
            );
          })()}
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
              打开手机 WhatsApp → 已关联设备 → 关联新设备，扫描下方二维码。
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
