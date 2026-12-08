import {
  BookOpenIcon,
  LayersIcon,
  PlugIcon,
  SlidersHorizontalIcon,
  TerminalIcon,
} from "lucide-react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useActiveSpace, useWorkspaceStore } from "@/store/workspace-store";

const BOT_PRESETS = [
  {
    name: "调研专员",
    avatar: "研",
    role: "DeepSeek-R1 · 资料与竞品调研",
    desc: "适合跨文档归纳、行业检索与长文结构化总结",
  },
  {
    name: "运营助理",
    avatar: "运",
    role: "DeepSeek-V3 · 内容与客户跟进",
    desc: "起草对外通知、整理客户反馈与活动复盘",
  },
  {
    name: "工程师",
    avatar: "工",
    role: "pi-coding-agent · 沙箱",
    desc: "绑定本地代码目录，异步排查、修改与跑测",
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
  const setActiveDialog = useWorkspaceStore((s) => s.setActiveDialog);
  const openMemoriesView = useWorkspaceStore((s) => s.openMemoriesView);
  const openAppSettings = useWorkspaceStore((s) => s.openAppSettings);
  const setView = useWorkspaceStore((s) => s.setView);
  const setSheetOpen = useWorkspaceStore((s) => s.setSheetOpen);
  const setDark = useWorkspaceStore((s) => s.setDark);
  const addBot = useWorkspaceStore((s) => s.addBot);
  const createSpace = useWorkspaceStore((s) => s.createSpace);

  const close = () => setActiveDialog(null);

  return (
    <>
      {/* ⌘K Command Palette */}
      <CommandDialog
        open={activeDialog === "cmd"}
        onOpenChange={(open) => setActiveDialog(open ? "cmd" : null)}
        title="搜索与命令"
        description="搜索历史记录、空间记忆或快捷跳转"
      >
        <Command>
          <CommandInput placeholder="搜索历史记录、空间记忆或快捷跳转…" />
          <CommandList>
            <CommandEmpty>未找到匹配命令</CommandEmpty>
            <CommandGroup heading="快捷跳转">
              <CommandItem
                onSelect={() => {
                  close();
                  openMemoriesView();
                }}
              >
                <BookOpenIcon />
                <span>管理当前空间长期记忆</span>
              </CommandItem>
              <CommandItem
                onSelect={() => {
                  close();
                  setView("scopes");
                }}
              >
                <SlidersHorizontalIcon />
                <span>配置当前空间数据源</span>
              </CommandItem>
              <CommandItem
                onSelect={() => {
                  close();
                  openAppSettings("accounts");
                }}
              >
                <PlugIcon />
                <span>应用设置 · 全局外部账号授权</span>
              </CommandItem>
              <CommandItem
                onSelect={() => {
                  close();
                  setSheetOpen(true);
                }}
              >
                <TerminalIcon />
                <span>查看工程师执行轨迹与代码变更</span>
              </CommandItem>
              <CommandItem
                onSelect={() => {
                  close();
                  setDark();
                }}
              >
                <LayersIcon />
                <span>切换浅色 / 深色主题</span>
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>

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
        onOpenChange={(open) => setActiveDialog(open ? "new-space" : null)}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>新建空间</DialogTitle>
            <DialogDescription>
              按上下文边界划分：耦合项目放一起，需保密或隔离的外部领域再新建空间。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => createSpace("客户交付")}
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
              onClick={() => createSpace("技术攻坚")}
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
            <DialogTitle>连接个人 WhatsApp</DialogTitle>
            <DialogDescription>
              打开手机 WhatsApp → 已关联设备 → 关联新设备，扫描下方二维码。消息仅保存在本地。
            </DialogDescription>
          </DialogHeader>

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
            <span>已连接设备 iPhone 16 Pro</span>
          </div>

          <DialogFooter>
            <Button size="sm" onClick={close}>
              完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
