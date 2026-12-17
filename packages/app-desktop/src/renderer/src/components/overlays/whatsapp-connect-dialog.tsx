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
import { useWorkspaceStore } from "@/store/workspace-store";

export function WhatsAppConnectDialog({
  open,
  onOpenChange,
  onConnected,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onConnected: (id: string) => void;
}) {
  const connect = useWorkspaceStore((s) => s.connectWhatsApp);
  const online = useWorkspaceStore((s) => s.coreStatus === "connected");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    try {
      const account = await connect();
      onOpenChange(false);
      onConnected(account.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setError("");
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>连接本机 WhatsApp</DialogTitle>
          <DialogDescription>
            请先在 Mac 上登录官方 WhatsApp。Lila 会通过 wa-mcp
            在本机同步并保存所有可见聊天的消息，不会发送消息或更改已读状态。
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          启用 WhatsApp
          的空间可跨聊天查询。关注范围只影响动态、提醒和简报。查询内容可能发送至该空间使用的模型。
        </p>
        {(!online || error) && (
          <p role="alert" className="break-words text-sm text-destructive-foreground">
            {online ? error : "请先连接 Lila Core"}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button disabled={busy || !online} onClick={() => void run()}>
            {busy ? "正在检查本机数据…" : "连接并选择关注范围"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
