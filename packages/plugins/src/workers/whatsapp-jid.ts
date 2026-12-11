import type { ScopeDescriptor } from "@lila/protocol";

export type WhatsAppIdKind = "pn" | "lid";

export function extractBareWhatsAppId(
  jidOrDigits: string | null | undefined,
): string {
  if (!jidOrDigits) return "";
  const trimmed = jidOrDigits.trim();
  if (!trimmed) return "";
  const withoutDomain = trimmed.split("@")[0] ?? trimmed;
  const withoutDevice = withoutDomain.split(":")[0] ?? withoutDomain;
  return withoutDevice.replace(/^\+/, "").trim();
}

export function isPureNumericDisplayName(name: string): boolean {
  return /^\+?\d{5,}$/.test(name.trim());
}

export function isGroupJid(jid: string): boolean {
  return jid.endsWith("@g.us");
}

export function inferWhatsAppIdKindFromJid(
  jidOrDigits: string | null | undefined,
): WhatsAppIdKind | null {
  if (!jidOrDigits) return null;
  const trimmed = jidOrDigits.trim().toLowerCase();
  if (trimmed.endsWith("@s.whatsapp.net")) return "pn";
  if (trimmed.endsWith("@lid")) return "lid";
  return null;
}

export function isLikelyPhoneDigits(digits: string): boolean {
  const clean = digits.replace(/^\+/, "").trim();
  // Real E.164 phone numbers are typically 8-13 digits; 14+ digits are usually internal WhatsApp LIDs
  return /^\d{8,13}$/.test(clean);
}

export function formatPhoneFallback(digits: string): string | null {
  const clean = digits.replace(/^\+/, "").trim();
  if (!isLikelyPhoneDigits(clean)) return null;
  return `+${clean}`;
}

export function normalizeDirectJid(jid: string): string {
  const trimmed = jid.trim();
  if (!trimmed || isGroupJid(trimmed) || trimmed === "status@broadcast" || trimmed.endsWith("@newsletter")) {
    return trimmed;
  }
  const bare = extractBareWhatsAppId(trimmed);
  if (!bare) return trimmed;
  const kind = inferWhatsAppIdKindFromJid(trimmed);
  if (kind === "pn") return `${bare}@s.whatsapp.net`;
  if (kind === "lid") return `${bare}@lid`;
  return trimmed;
}

/**
 * Tracks bidirectional WhatsApp PN (`@s.whatsapp.net`) <-> LID (`@lid`) alias
 * equivalence classes so the same human contact always resolves to a single
 * canonical JID (preferring `@s.whatsapp.net` whenever a phone number is known).
 */
export class WhatsAppIdentityStore {
  private readonly aliasLinks = new Map<string, Set<string>>();
  private readonly idKinds = new Map<string, WhatsAppIdKind>();

  registerKind(jidOrDigits: string | null | undefined, explicitKind?: WhatsAppIdKind): void {
    const bare = extractBareWhatsAppId(jidOrDigits);
    if (!bare) return;
    const inferred = explicitKind ?? inferWhatsAppIdKindFromJid(jidOrDigits);
    if (!inferred) return;
    // Explicit PN/LID tags from Baileys events/mappings are authoritative
    this.idKinds.set(bare, inferred);
  }

  linkAliases(
    idA: string | null | undefined,
    idB: string | null | undefined,
  ): boolean {
    this.registerKind(idA);
    this.registerKind(idB);

    const bareA = extractBareWhatsAppId(idA);
    const bareB = extractBareWhatsAppId(idB);
    if (!bareA || !bareB || bareA === bareB) return false;

    let changed = false;
    let setA = this.aliasLinks.get(bareA);
    if (!setA) {
      setA = new Set();
      this.aliasLinks.set(bareA, setA);
    }
    if (!setA.has(bareB)) {
      setA.add(bareB);
      changed = true;
    }

    let setB = this.aliasLinks.get(bareB);
    if (!setB) {
      setB = new Set();
      this.aliasLinks.set(bareB, setB);
    }
    if (!setB.has(bareA)) {
      setB.add(bareA);
      changed = true;
    }

    return changed;
  }

  linkLidAndPn(
    lid: string | null | undefined,
    pn: string | null | undefined,
  ): boolean {
    this.registerKind(lid, "lid");
    this.registerKind(pn, "pn");
    return this.linkAliases(lid, pn);
  }

  getConnectedBareIds(jidOrDigits: string | null | undefined): string[] {
    const start = extractBareWhatsAppId(jidOrDigits);
    if (!start) return [];

    const visited = new Set<string>([start]);
    const queue: string[] = [start];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const neighbors = this.aliasLinks.get(current);
      if (!neighbors) continue;
      for (const next of neighbors) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    return Array.from(visited);
  }

  getKind(bareId: string): WhatsAppIdKind | null {
    const explicit = this.idKinds.get(bareId);
    if (explicit) return explicit;
    if (isLikelyPhoneDigits(bareId)) return "pn";
    if (/^\d{14,}$/.test(bareId)) return "lid";
    return null;
  }

  resolveCanonicalJid(jid: string): string {
    const normalized = normalizeDirectJid(jid);
    if (!normalized || isGroupJid(normalized) || normalized === "status@broadcast" || normalized.endsWith("@newsletter")) {
      return normalized;
    }

    this.registerKind(normalized);
    const bare = extractBareWhatsAppId(normalized);
    if (!bare) return normalized;

    const cluster = this.getConnectedBareIds(bare);
    const pnCandidates = cluster
      .filter((id) => this.getKind(id) === "pn")
      .sort();
    if (pnCandidates.length > 0) {
      // Keep current bare ID if it is already a known PN; otherwise pick deterministic PN
      const chosenPn = pnCandidates.includes(bare) ? bare : pnCandidates[0]!;
      return `${chosenPn}@s.whatsapp.net`;
    }

    const lidCandidates = cluster
      .filter((id) => this.getKind(id) === "lid")
      .sort();
    if (lidCandidates.length > 0) {
      const chosenLid = lidCandidates.includes(bare) ? bare : lidCandidates[0]!;
      return `${chosenLid}@lid`;
    }

    return normalized;
  }

  getAliasJids(jid: string): string[] {
    const normalized = normalizeDirectJid(jid);
    if (!normalized) return [];
    if (isGroupJid(normalized)) return [normalized];

    const out = new Set<string>([normalized]);
    const canonical = this.resolveCanonicalJid(normalized);
    out.add(canonical);

    for (const bare of this.getConnectedBareIds(normalized)) {
      const kind = this.getKind(bare);
      if (kind === "pn") {
        out.add(`${bare}@s.whatsapp.net`);
      } else if (kind === "lid") {
        out.add(`${bare}@lid`);
      }
    }
    return Array.from(out);
  }

  /**
   * Returns a map of `aliasJid -> canonicalJid` (primarily `<lid>@lid -> <pn>@s.whatsapp.net`)
   * for all contacts whose LID and PN are linked.
   */
  buildCanonicalAliasMap(): Record<string, string> {
    const map: Record<string, string> = {};
    for (const bare of this.aliasLinks.keys()) {
      const kind = this.getKind(bare);
      if (!kind) continue;
      const sourceJid = kind === "lid" ? `${bare}@lid` : `${bare}@s.whatsapp.net`;
      const canonical = this.resolveCanonicalJid(sourceJid);
      if (canonical && canonical !== sourceJid) {
        map[sourceJid] = canonical;
      }
    }
    return map;
  }

  exportLinkPairs(): Array<[string, string]> {
    const seenPairs = new Set<string>();
    const links: Array<[string, string]> = [];
    for (const [a, peers] of this.aliasLinks.entries()) {
      for (const b of peers) {
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seenPairs.has(key)) continue;
        seenPairs.add(key);
        links.push([a, b]);
      }
    }
    return links;
  }

  exportKnownKinds(): Record<string, WhatsAppIdKind> {
    const out: Record<string, WhatsAppIdKind> = {};
    for (const [bare, kind] of this.idKinds.entries()) {
      out[bare] = kind;
    }
    return out;
  }

  dedupeChats(
    chats: Iterable<ScopeDescriptor>,
    resolveName: (jid: string) => string | null,
  ): ScopeDescriptor[] {
    const merged = new Map<
      string,
      {
        scope: ScopeDescriptor;
        aliasJids: Set<string>;
      }
    >();

    for (const chat of chats) {
      const rawJid = normalizeDirectJid(chat.externalId);
      if (!rawJid) continue;
      const canonicalJid = this.resolveCanonicalJid(rawJid);
      const isGroup = isGroupJid(canonicalJid);
      const existing = merged.get(canonicalJid);

      const candidateName = pickPreferredChatName(
        existing?.scope.name,
        chat.name,
        resolveName(canonicalJid) ?? resolveName(rawJid),
        canonicalJid,
      );

      const aliasJids = existing?.aliasJids ?? new Set<string>();
      for (const alias of this.getAliasJids(canonicalJid)) {
        aliasJids.add(alias);
      }
      aliasJids.add(rawJid);

      const otherAliases = Array.from(aliasJids).filter((a) => a !== canonicalJid);
      merged.set(canonicalJid, {
        scope: {
          externalId: canonicalJid,
          name: candidateName,
          scopeType: isGroup ? "group" : "chat",
          meta: {
            ...(existing?.scope.meta ?? {}),
            ...(chat.meta ?? {}),
            isGroup,
            ...(otherAliases.length > 0 ? { aliasJids: otherAliases } : {}),
          },
        },
        aliasJids,
      });
    }

    return Array.from(merged.values()).map((entry) => entry.scope);
  }
}

export function pickPreferredChatName(
  existingName: string | undefined,
  incomingName: string | undefined,
  resolvedContactName: string | null | undefined,
  canonicalJid: string,
): string {
  const candidates = [resolvedContactName, incomingName, existingName]
    .map((v) => v?.trim() ?? "")
    .filter(Boolean);

  // Prefer any non-numeric real display name first
  for (const name of candidates) {
    if (!isPureNumericDisplayName(name) && !name.includes("@")) {
      return name;
    }
  }

  // Fallback to formatted phone number if canonicalJid is a PN
  const bare = extractBareWhatsAppId(canonicalJid);
  const phone = formatPhoneFallback(bare);
  if (phone) return phone;

  return candidates[0] || bare || canonicalJid;
}
