import type { ConnectorAccountView } from "@lila/protocol";

export function extractWhatsAppContactNames(
  accounts: ConnectorAccountView[],
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const acc of accounts) {
    if (acc.connectorId !== "whatsapp") continue;
    const raw = acc.meta?.contactNames;
    if (raw && typeof raw === "object") {
      for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
        if (typeof val === "string" && val.trim()) {
          merged[key] = val.trim();
        }
      }
    }
    const selfName =
      typeof acc.meta?.selfName === "string" ? acc.meta.selfName.trim() : "";
    if (selfName) {
      if (typeof acc.meta?.selfPhone === "string" && acc.meta.selfPhone) {
        merged[acc.meta.selfPhone] = selfName;
      }
      if (typeof acc.meta?.selfLid === "string" && acc.meta.selfLid) {
        merged[acc.meta.selfLid] = selfName;
      }
    }
  }
  return merged;
}

/**
 * Replaces known WhatsApp numeric IDs (`@85266530646` or standalone known LID/phone IDs)
 * with their resolved contact display names for UI presentation.
 * Only replaces IDs explicitly present in `contactNames` so arbitrary numbers/URLs are untouched.
 */
export function resolveContactIdsInText(
  text: string,
  contactNames: Record<string, string>,
): string {
  if (!text || Object.keys(contactNames).length === 0) {
    return text;
  }

  let next = text.replace(/@(\d{6,20})\b/g, (full, digits: string) => {
    const name = contactNames[digits];
    return name ? `@${name}` : full;
  });

  next = next.replace(
    /(?<![A-Za-z0-9_/@.-])(\d{8,20})(?![A-Za-z0-9_@.-])/g,
    (full, digits: string) => {
      const name = contactNames[digits];
      return name ?? full;
    },
  );

  return next;
}
