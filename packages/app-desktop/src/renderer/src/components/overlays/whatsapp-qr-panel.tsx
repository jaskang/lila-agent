import { useEffect } from "react";
import { StatusDot } from "@/components/icons/brand-icons";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useWorkspaceStore } from "@/store/workspace-store";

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

export function WhatsAppQrPanel({
  active,
  onGoToScopes,
}: {
  active: boolean;
  onGoToScopes: () => void;
}) {
  const coreStatus = useWorkspaceStore((s) => s.coreStatus);
  const whatsappAuth = useWorkspaceStore((s) => s.whatsappAuth);
  const connectWhatsApp = useWorkspaceStore((s) => s.connectWhatsApp);

  useEffect(() => {
    if (
      active &&
      coreStatus === "connected" &&
      whatsappAuth.status === "idle"
    ) {
      void connectWhatsApp(false);
    }
  }, [active, coreStatus, whatsappAuth.status, connectWhatsApp]);

  if (coreStatus === "connected") {
    return (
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
              onClick={onGoToScopes}
            >
              前往勾选群聊与联系人
            </Button>
          </div>
        ) : whatsappAuth.qrDataUrl ? (
          <div className="rounded-xl bg-background p-2.5 ring-1 ring-border">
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
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 py-2">
      <div className="mx-auto grid size-[168px] grid-cols-9 gap-[3px] rounded-xl bg-background p-3 ring-1 ring-border">
        {QR_PATTERN.map((cell, idx) => (
          <span
            key={idx}
            className={cell ? "rounded-[1.5px] bg-foreground" : "rounded-[1.5px]"}
          />
        ))}
      </div>
      <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-success-foreground">
        <StatusDot tone="success" />
        <span>预览模式演示二维码</span>
      </div>
    </div>
  );
}
