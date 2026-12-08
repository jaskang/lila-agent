import type { SVGProps } from "react";
import { FolderIcon, MailIcon, PlugIcon } from "lucide-react";
import type { ChannelIcon, Tone } from "@/store/workspace-store";
import { cn } from "@/lib/utils";

export function WhatsAppIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21" />
      <path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1" />
    </svg>
  );
}

export function GitHubIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

export function AsanaIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="7.5" r="3.4" />
      <circle cx="6.6" cy="16.5" r="3.4" />
      <circle cx="17.4" cy="16.5" r="3.4" />
    </svg>
  );
}

export function ChannelGlyph({
  icon,
  className,
}: {
  icon: ChannelIcon;
  className?: string;
}) {
  switch (icon) {
    case "whatsapp":
      return <WhatsAppIcon className={cn("size-3.5 shrink-0", className)} />;
    case "github":
      return <GitHubIcon className={cn("size-3.5 shrink-0", className)} />;
    case "asana":
      return <AsanaIcon className={cn("size-3.5 shrink-0", className)} />;
    case "mail":
      return <MailIcon className={cn("size-3.5 shrink-0", className)} />;
    case "folder":
      return <FolderIcon className={cn("size-3.5 shrink-0", className)} />;
    default:
      return <PlugIcon className={cn("size-3.5 shrink-0", className)} />;
  }
}

export function StatusDot({
  tone,
  pulse = false,
  className,
}: {
  tone: Tone;
  pulse?: boolean;
  className?: string;
}) {
  const toneClass =
    tone === "success"
      ? "bg-success"
      : tone === "warning"
        ? "bg-warning"
        : tone === "info"
          ? "bg-info"
          : tone === "destructive"
            ? "bg-destructive"
            : "bg-muted-foreground/40";

  if (pulse) {
    return (
      <span
        aria-hidden="true"
        className={cn("relative inline-flex size-1.5 shrink-0", className)}
      >
        <span
          className={cn(
            "lila-dot-ripple absolute inset-0 rounded-full",
            toneClass,
          )}
        />
        <span className={cn("relative inline-flex size-full rounded-full", toneClass)} />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-1.5 shrink-0 rounded-full", toneClass, className)}
    />
  );
}
