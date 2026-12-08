import { useEffect, useState } from "react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SpaceSearchDialog } from "@/components/overlays/space-search-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

const BOT_PRESETS = [
  {
    name: "工程师",
    avatar: "工",
    roleKey: "engineer",
    executorKind: "pi_coding" as const,
    modelProfile: "worker_coding" as const,
    role: "pi-coding-agent · 沙箱（可切换 agy / codex）",
    desc: "绑定本地代码目录，异步排查、修改、跑测与提交审批",
  },
  {
    name: "调研专员",
    avatar: "研",
    roleKey: "researcher",
    executorKind: "builtin" as const,
    modelProfile: "worker_reasoning" as const,
    role: "DeepSeek-R1 · 资料与竞品调研",
    desc: "适合跨文档归纳、行业检索与长文结构化总结",
  },
  {
    name: "运营助理",
    avatar: "运",
    roleKey: "ops",
    executorKind: "builtin" as const,
    modelProfile: "worker_reasoning" as const,
    role: "DeepSeek-V3 · 内容与客户跟进",
    desc: "起草对外通知、整理客户反馈与活动复盘",
  },
];

const QR_PATTERN = [
  1, 1, 1, 0, 1, 0, 1, 1, 1,
  1, 0, 1, 1, 0, 1, 1, 0, 1,
  1, 1, 1, 0, 1, 0, 1, 1, 1,
  0, 1, 0, 1, 1, 1, 0, 1, 0,
  1, 0, 1, 1, 0, 1, 1, 0, 1,
  0, 1, 1, 0, 1, 0, 0, 1, 1,
  1, 1, 1, 0, 1, 1, 0, 1, 0,
  1, 0, 1, 1, 0, 0, 1, 0, 1,
  1, 1, 1, 0, 1, 1, 1, 1, 0,
];

export function WorkspaceDialogs() {
  const space = useActiveSpace();
  const activeDialog = useWorkspaceStore((s) => s.activeDialog);
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const whatsappAuth = useWorkspaceStore((s) => s.whatsappAuth);
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const setView = useWorkspaceStore((s) => s.setView);
  const addBot = useWorkspaceStore((s) => s.addBot);
  const createSpace = useWorkspaceStore((s) => s.createSpace);
  const connectWhatsApp = useWorkspaceStore((s) => s.connectWhatsApp);

  const [customSpaceName, setCustomSpaceName] = useState("");

  useEffect(() => {
    if (
      activeDialog === "qr" &&
      coreStatus === "connected" &&
      whatsappAuth.status === "idle"
    ) {
      void connectWhatsApp(false);
    }
  }, [activeDialog, coreStatus, whatsappAuth.status, connectWhatsApp]);

  const close = () => setActiveDialog(null);

  return (
    <>
      <SpaceSearchDialog key={space.id} open={activeDialog === "cmd"} />

      {/* Add Team Member Dialog */}
      <Dialog
        open={activeDialog === "add-bot"}
        onOpenChange={(open) => setActiveDialog(open ? "add-bot" : null)}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>为「{space.name}」空间添加成员</DialogTitle>
            <DialogDescription>
              专业成员默认静默，接到 Lila 调度或被 @ 时在隔离上下文中异步干活。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            {BOT_PRESETS.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() => addBot(tpl)}
                className="flex flex-col gap-1 rounded-[9px] bg-surface px-3 py-2.5 text-left transition-colors hover:bg-accent"
              >
                <div className="flex items-center gap-2">
                  <Avatar size="sm" className="size-[22px]">
                    <AvatarFallback className="bg-background text-[11px] font-semibold text-foreground">
                      {tpl.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <span className="text-[13px] font-semibold text-foreground">
                    {tpl.name}
                  </span>
                  <span className="ml-auto text-[11.5px] text-muted-foreground/75">
                    {tpl.role}
                  </span>
                </div>
                <div className="pl-[30px] text-xs text-muted-foreground">
                  {tpl.desc}
                </div>
              </button>
            ))}
          </div>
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
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>新建空间</DialogTitle>
            <DialogDescription>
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
                className="h-8 flex-1 text-[13px]"
              />
              <Button
                size="sm"
                disabled={!customSpaceName.trim()}
                className="h-8 rounded-lg px-3 text-xs"
                onClick={() => {
                  if (!customSpaceName.trim()) return;
                  createSpace(customSpaceName.trim(), "work-default");
                  setCustomSpaceName("");
                }}
              >
                创建
              </Button>
            </div>

            <div className="text-[11px] font-medium text-muted-foreground">
              或从内置模板快速创建
            </div>

            <button
              type="button"
              onClick={() => createSpace("个人", "personal")}
              className="flex flex-col gap-0.5 rounded-[9px] bg-surface px-3 py-2.5 text-left transition-colors hover:bg-accent"
            >
              <div className="text-[13px] font-semibold text-foreground">
                个人
              </div>
              <div className="text-xs text-muted-foreground">
                个人生活、学习笔记与私密事务，与工作空间彻底隔离
              </div>
            </button>

            <button
              type="button"
              onClick={() => createSpace("客户交付", "client-delivery")}
              className="flex flex-col gap-0.5 rounded-[9px] bg-surface px-3 py-2.5 text-left transition-colors hover:bg-accent"
            >
              <div className="text-[13px] font-semibold text-foreground">
                客户交付
              </div>
              <div className="text-xs text-muted-foreground">
                预设 Lila + 事务专员，隔离外部客户沟通与邮件边界
              </div>
            </button>

            <button
              type="button"
              onClick={() => createSpace("技术攻坚", "deep-tech")}
              className="flex flex-col gap-0.5 rounded-[9px] bg-surface px-3 py-2.5 text-left transition-colors hover:bg-accent"
            >
              <div className="text-[13px] font-semibold text-foreground">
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
            <DialogTitle>连接个人 WhatsApp（独立子进程）</DialogTitle>
            <DialogDescription>
              打开手机 WhatsApp → 已关联设备 → 关联新设备，扫描下方二维码。会话密钥仅保存在本地受限目录，发信 100% 需人工确认。
            </DialogDescription>
          </DialogHeader>

          {coreStatus === "connected" ? (
            <div className="flex flex-col items-center gap-3 py-2">
              {whatsappAuth.status === "connected" ? (
                <div className="flex flex-col items-center gap-2 rounded-xl bg-success/10 px-5 py-6 text-center">
                  <div className="flex items-center gap-1.5 text-sm font-semibold text-success-foreground">
                    <StatusDot tone="success" />
                    <span>{whatsappAuth.displayName || "WhatsApp 长连接在线"}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    已建立独立子进程长连接，可前往「数据源」勾选要同步进当前空间的客户群与联系人。
                  </p>
                  <Button
                    size="xs"
                    className="mt-1 h-7 rounded-lg px-3 text-xs"
                    onClick={() => {
                      close();
                      setView("scopes");
                    }}
                  >
                    前往勾选群聊与联系人
                  </Button>
                </div>
              ) : whatsappAuth.qrDataUrl ? (
                <div className="rounded-xl bg-white p-2.5 ring-1 ring-border">
                  <img
                    src={whatsappAuth.qrDataUrl}
                    alt="WhatsApp 绑定二维码"
                    className="size-[208px] rounded-md"
                  />
                </div>
              ) : (
                <div className="flex size-[208px] flex-col items-center justify-center gap-2 rounded-xl bg-surface text-xs text-muted-foreground ring-1 ring-border">
                  <Spinner className="size-5" />
                  <span>正在生成二维码…</span>
                </div>
              )}

              <div className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
                <StatusDot
                  tone={
                    whatsappAuth.status === "connected"
                      ? "success"
                      : whatsappAuth.status === "error"
                        ? "destructive"
                        : "warning"
                  }
                />
                <span>
                  {whatsappAuth.message ||
                    (whatsappAuth.status === "qr"
                      ? "请用手机 WhatsApp 扫描二维码"
                      : "等待独立子进程就绪…")}
                </span>
              </div>
            </div>
          ) : (
            <>
              <div className="mx-auto my-2 grid size-[168px] grid-cols-9 gap-[3px] rounded-xl bg-white p-3 ring-1 ring-border">
                {QR_PATTERN.map((cell, idx) => (
                  <span
                    key={idx}
                    className={
                      cell ? "rounded-[1.5px] bg-black" : "rounded-[1.5px]"
                    }
                  />
                ))}
              </div>
              <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-success-foreground">
                <StatusDot tone="success" />
                <span>预览模式演示二维码</span>
              </div>
            </>
          )}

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
