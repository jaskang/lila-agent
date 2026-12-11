import type { MessageAttachment } from "@lila/protocol";
import {
  DownloadIcon,
  ExternalLinkIcon,
  FileArchiveIcon,
  FileAudioIcon,
  FileCodeIcon,
  FileIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoIcon,
  ImageIcon,
} from "lucide-react";
import { useState } from "react";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@/components/ui/attachment";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { coreClient } from "@/lib/core-client";
import { cn } from "@/lib/utils";

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getAttachmentIcon(name: string, mediaType: string) {
  const lowerMime = mediaType.toLowerCase();
  const lowerName = name.toLowerCase();
  if (lowerMime.startsWith("image/")) return ImageIcon;
  if (lowerMime.startsWith("audio/")) return FileAudioIcon;
  if (lowerMime.startsWith("video/")) return FileVideoIcon;
  if (
    lowerMime.includes("spreadsheet") ||
    lowerMime === "text/csv" ||
    /\.(csv|tsv|xlsx|xls)$/i.test(lowerName)
  ) {
    return FileSpreadsheetIcon;
  }
  if (
    lowerMime.includes("zip") ||
    lowerMime.includes("tar") ||
    lowerMime.includes("gzip") ||
    /\.(zip|tar|gz|7z|rar)$/i.test(lowerName)
  ) {
    return FileArchiveIcon;
  }
  if (
    /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|swift|c|h|cpp|hpp|cs|rb|php|sh|zsh|bash|sql|json|jsonl|yaml|yml|toml|xml|html|css|scss|diff|patch)$/i.test(
      lowerName,
    ) ||
    lowerMime.includes("json") ||
    lowerMime.includes("javascript") ||
    lowerMime.includes("typescript") ||
    lowerMime.includes("xml")
  ) {
    return FileCodeIcon;
  }
  if (
    lowerMime === "application/pdf" ||
    lowerMime.startsWith("text/") ||
    /\.(pdf|md|markdown|txt|doc|docx|rtf|log)$/i.test(lowerName)
  ) {
    return FileTextIcon;
  }
  return FileIcon;
}

export function openAttachmentUrl(url: string): void {
  if (window.lila?.openExternal) {
    void window.lila.openExternal(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export interface PreviewImageTarget {
  src: string;
  name: string;
  size?: number;
  downloadUrl?: string;
}

export function ImageLightboxDialog({
  image,
  onClose,
}: {
  image: PreviewImageTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={image !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex max-h-[88vh] max-w-[min(90vw,860px)] flex-col gap-3">
        <DialogHeader className="pr-8">
          <DialogTitle className="truncate text-sm font-medium">
            {image?.name ?? "图片预览"}
          </DialogTitle>
          {image?.size !== undefined && (
            <DialogDescription className="text-xs">
              {formatFileSize(image.size)}
            </DialogDescription>
          )}
        </DialogHeader>
        {image && (
          <>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-lg bg-muted/40 p-2">
              <img
                src={image.src}
                alt={image.name}
                className="max-h-[68vh] max-w-full rounded-md object-contain"
              />
            </div>
            {image.downloadUrl && (
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => openAttachmentUrl(image.src)}
                >
                  <ExternalLinkIcon className="size-3.5" />
                  在浏览器打开
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => openAttachmentUrl(image.downloadUrl!)}
                >
                  <DownloadIcon className="size-3.5" />
                  下载原图
                </Button>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function MessageAttachmentsList({
  attachments,
  align = "end",
  className,
}: {
  attachments: MessageAttachment[];
  align?: "start" | "end";
  className?: string;
}) {
  const [previewImage, setPreviewImage] = useState<PreviewImageTarget | null>(null);

  if (attachments.length === 0) return null;

  const images = attachments.filter((a) => a.kind === "image");
  const files = attachments.filter((a) => a.kind !== "image");

  return (
    <>
      <div
        className={cn(
          "flex max-w-[72%] flex-col gap-1.5",
          align === "end" ? "items-end" : "items-start",
          className,
        )}
      >
        {images.length > 0 && (
          <div
            className={cn(
              "flex flex-wrap gap-1.5",
              align === "end" ? "justify-end" : "justify-start",
            )}
          >
            {images.map((img) => {
              const src = coreClient.getAttachmentUrl(img.id);
              const downloadUrl = coreClient.getAttachmentUrl(img.id, {
                download: true,
              });
              if (!src) {
                return (
                  <Attachment key={img.id} size="sm" className="max-w-[240px]">
                    <AttachmentMedia>
                      <ImageIcon />
                    </AttachmentMedia>
                    <AttachmentContent>
                      <AttachmentTitle>{img.name}</AttachmentTitle>
                      <AttachmentDescription>
                        {formatFileSize(img.size)}
                      </AttachmentDescription>
                    </AttachmentContent>
                  </Attachment>
                );
              }
              return (
                <button
                  key={img.id}
                  type="button"
                  onClick={() =>
                    setPreviewImage({
                      src,
                      name: img.name,
                      size: img.size,
                      downloadUrl: downloadUrl ?? undefined,
                    })
                  }
                  title={`点击查看大图：${img.name}`}
                  className={cn(
                    "group/img relative overflow-hidden rounded-xl border border-border bg-muted/40 transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    images.length === 1
                      ? "max-h-[260px] max-w-[320px]"
                      : "size-[120px]",
                  )}
                >
                  <img
                    src={src}
                    alt={img.name}
                    loading="lazy"
                    className={cn(
                      "block object-cover",
                      images.length === 1
                        ? "max-h-[260px] max-w-[320px] object-contain"
                        : "size-full",
                    )}
                  />
                </button>
              );
            })}
          </div>
        )}

        {files.length > 0 && (
          <div
            className={cn(
              "flex flex-wrap gap-1.5",
              align === "end" ? "justify-end" : "justify-start",
            )}
          >
            {files.map((file) => {
              const Icon = getAttachmentIcon(file.name, file.mediaType);
              const url = coreClient.getAttachmentUrl(file.id);
              return (
                <Attachment key={file.id} size="sm" className="max-w-[260px]">
                  {url && (
                    <AttachmentTrigger
                      aria-label={`打开附件 ${file.name}`}
                      onClick={() => openAttachmentUrl(url)}
                    />
                  )}
                  <AttachmentMedia>
                    <Icon />
                  </AttachmentMedia>
                  <AttachmentContent>
                    <AttachmentTitle>{file.name}</AttachmentTitle>
                    <AttachmentDescription>
                      {formatFileSize(file.size)}
                    </AttachmentDescription>
                  </AttachmentContent>
                </Attachment>
              );
            })}
          </div>
        )}
      </div>

      <ImageLightboxDialog
        image={previewImage}
        onClose={() => setPreviewImage(null)}
      />
    </>
  );
}
