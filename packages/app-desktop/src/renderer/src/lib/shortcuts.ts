export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform ||
    navigator.platform ||
    "";
  return /mac/i.test(platform) || /macintosh|mac os/i.test(ua);
}

export function formatShortcut(key: string, options?: { shift?: boolean }): string {
  const mac = isMacPlatform();
  if (mac) {
    return `${options?.shift ? "⇧" : ""}⌘${key}`;
  }
  return `Ctrl+${options?.shift ? "Shift+" : ""}${key}`;
}

export const SHORTCUTS = {
  search: () => formatShortcut("K"),
  toggleLeft: () => formatShortcut("B"),
  toggleRight: () => formatShortcut("\\"),
  focusComposer: () => formatShortcut("L"),
  newSpace: () => formatShortcut("N", { shift: true }),
  settings: () => formatShortcut(","),
  switchSpace: () => formatShortcut("1–9"),
  sendMessage: () => (isMacPlatform() ? "Enter" : "Enter"),
  submitCard: () => formatShortcut("Enter"),
  newLine: () => (isMacPlatform() ? "⇧Enter" : "Shift+Enter"),
} as const;
