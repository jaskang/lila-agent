import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  BoundScope,
  ConnectorAccountView,
  ExternalEventRecord,
  NormalizedExternalEvent,
  SpaceScheduleRecord,
  SpaceScope,
} from "@lila/protocol";
import { normalizeForFts } from "./spaces.js";

interface AccountRow {
  id: string;
  connector_id: string;
  display_name: string;
  auth_state: "connected" | "reauth_required" | "error";
  secret_ref: string;
  meta_json: string;
  updated_at: string;
}

interface FullScopeRow {
  id: string;
  space_id: string;
  account_id: string;
  connector_id: string;
  topic_id: string | null;
  scope_external_id: string;
  scope_name: string;
  scope_type: string;
  permissions_json: string;
  urgent_rules_json: string;
  sync_cursor: string | null;
  last_synced_at: string | null;
}

interface EventRow {
  id: string;
  account_id: string;
  space_id: string;
  scope_id: string;
  topic_id: string | null;
  connector_id: string;
  external_id: string;
  event_type: string;
  author: string;
  title: string | null;
  body: string;
  raw_url: string | null;
  occurred_at: string;
  ingested_at: string;
  is_urgent: number;
  digested_at: string | null;
}

interface ScheduleRow {
  id: string;
  space_id: string;
  name: string;
  cron_expr: string;
  timezone: string;
  kind: "digest" | "custom_prompt";
  prompt_template: string;
  enabled: number;
  last_run_at: string | null;
  next_run_at: string | null;
}

export interface StoredConnectorAccount extends ConnectorAccountView {
  secretRef: string;
}

export interface UrgentRuleConfig {
  authors?: string[];
  keywords?: string[];
}

export interface EnrichedBoundScope extends BoundScope {
  connectorId: string;
  enabled: boolean;
  urgentRules: UrgentRuleConfig;
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapAccountRow(row: AccountRow): StoredConnectorAccount {
  return {
    id: row.id,
    connectorId: row.connector_id,
    displayName: row.display_name,
    authState: row.auth_state,
    secretRef: row.secret_ref,
    meta: safeParseJson<Record<string, unknown>>(row.meta_json, {}),
    updatedAt: row.updated_at,
  };
}

function mapEventRow(row: EventRow): ExternalEventRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    spaceId: row.space_id,
    scopeId: row.scope_id,
    topicId: row.topic_id,
    connectorId: row.connector_id,
    externalId: row.external_id,
    eventType: row.event_type,
    author: row.author,
    title: row.title,
    body: row.body,
    rawUrl: row.raw_url,
    occurredAt: row.occurred_at,
    ingestedAt: row.ingested_at,
    isUrgent: row.is_urgent === 1,
    digestedAt: row.digested_at,
  };
}

function mapScheduleRow(row: ScheduleRow): SpaceScheduleRecord {
  return {
    id: row.id,
    spaceId: row.space_id,
    name: row.name,
    cronExpr: row.cron_expr,
    timezone: row.timezone,
    kind: row.kind,
    promptTemplate: row.prompt_template,
    enabled: row.enabled === 1,
    lastRunAt: row.last_run_at,
    nextRunAt: row.next_run_at,
  };
}

function buildFtsQuery(query: string): string {
  const normalized = normalizeForFts(query).replace(/"/g, " ");
  if (!normalized) return "";
  return normalized
    .split(" ")
    .filter(Boolean)
    .map((token) => `"${token}"`)
    .join(" ");
}

export class PluginRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  // ---- Connector Accounts ----

  listAccounts(): StoredConnectorAccount[] {
    const rows = this.db
      .prepare(
        `SELECT id, connector_id, display_name, auth_state, secret_ref, meta_json, updated_at
         FROM connector_accounts
         WHERE id != 'local-workspace-default' AND (connector_id != 'whatsapp' OR id='whatsapp-local')
         ORDER BY updated_at DESC`,
      )
      .all() as unknown as AccountRow[];
    return rows.map(mapAccountRow);
  }

  listAccountViews(): ConnectorAccountView[] {
    return this.listAccounts().map(
      ({ secretRef: _ignored, ...view }) => view,
    );
  }

  getAccount(accountId: string): StoredConnectorAccount | null {
    const row = this.db
      .prepare(
        `SELECT id, connector_id, display_name, auth_state, secret_ref, meta_json, updated_at
         FROM connector_accounts
         WHERE id = ? AND (connector_id != 'whatsapp' OR id='whatsapp-local')`,
      )
      .get(accountId) as unknown as AccountRow | undefined;
    return row ? mapAccountRow(row) : null;
  }

  upsertAccount(input: {
    id?: string;
    connectorId: string;
    displayName: string;
    authState: "connected" | "reauth_required" | "error";
    secretRef?: string;
    meta?: Record<string, unknown>;
  }): StoredConnectorAccount {
    const now = new Date().toISOString();
    const id = input.id?.trim() || `${input.connectorId}-${randomUUID().slice(0, 8)}`;
    const existing = this.getAccount(id);
    const secretRef =
      input.secretRef ?? existing?.secretRef ?? `connector:account:${id}`;

    if (existing) {
      this.db
        .prepare(
          `UPDATE connector_accounts
           SET display_name = ?, auth_state = ?, meta_json = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          input.displayName.trim(),
          input.authState,
          JSON.stringify(input.meta ?? existing.meta),
          now,
          id,
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO connector_accounts (id, connector_id, display_name, auth_state, secret_ref, meta_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.connectorId,
          input.displayName.trim(),
          input.authState,
          secretRef,
          JSON.stringify(input.meta ?? {}),
          now,
        );
    }

    return this.getAccount(id)!;
  }

  deleteAccount(accountId: string): StoredConnectorAccount | null {
    const existing = this.getAccount(accountId);
    if (!existing) return null;
    this.db.prepare("DELETE FROM connector_accounts WHERE id = ?").run(accountId);
    return existing;
  }

  // ---- Scopes ----

  bindScope(input: {
    spaceId: string;
    accountId: string;
    scopeExternalId: string;
    scopeName: string;
    scopeType: string;
    topicId?: string | null;
    urgentRules?: UrgentRuleConfig;
  }): SpaceScope {
    const account = this.getAccount(input.accountId);
    if (!account) {
      throw new Error(`外部账号不存在：${input.accountId}`);
    }

    const resolvedExternalId = input.scopeExternalId;
    const existing = this.db
      .prepare(
        `SELECT id FROM space_scopes
         WHERE space_id = ? AND account_id = ? AND scope_external_id = ?`,
      )
      .get(input.spaceId, input.accountId, resolvedExternalId) as unknown as
      | { id: string }
      | undefined;

    const urgentJson = JSON.stringify(input.urgentRules ?? {});
    if (existing) {
      this.db
        .prepare(
          `UPDATE space_scopes
           SET scope_name = ?, scope_type = ?, topic_id = ?, permissions_json = ?, urgent_rules_json = ?
           WHERE id = ?`,
        )
        .run(
          input.scopeName.trim(),
          input.scopeType,
          input.topicId ?? null,
          JSON.stringify({ enabled: true }),
          urgentJson,
          existing.id,
        );
      return {
        id: existing.id,
        spaceId: input.spaceId,
        accountId: input.accountId,
        connectorId: account.connectorId,
        topicId: input.topicId ?? null,
        scopeExternalId: resolvedExternalId,
        scopeName: input.scopeName.trim(),
        scopeType: input.scopeType,
        enabled: true,
        ...(input.urgentRules?.keywords?.length
          ? { urgentKeywords: input.urgentRules.keywords }
          : {}),
        ...(input.urgentRules?.authors?.length
          ? { urgentAuthors: input.urgentRules.authors }
          : {}),
      };
    }

    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO space_scopes (id, space_id, account_id, topic_id, scope_external_id, scope_name, scope_type, permissions_json, urgent_rules_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.spaceId,
        input.accountId,
        input.topicId ?? null,
        resolvedExternalId,
        input.scopeName.trim(),
        input.scopeType,
        JSON.stringify({ enabled: true }),
        urgentJson,
      );

    return {
      id,
      spaceId: input.spaceId,
      accountId: input.accountId,
      connectorId: account.connectorId,
      topicId: input.topicId ?? null,
      scopeExternalId: resolvedExternalId,
      scopeName: input.scopeName.trim(),
      scopeType: input.scopeType,
      enabled: true,
      ...(input.urgentRules?.keywords?.length
        ? { urgentKeywords: input.urgentRules.keywords }
        : {}),
      ...(input.urgentRules?.authors?.length
        ? { urgentAuthors: input.urgentRules.authors }
        : {}),
    };
  }

  listBoundScopesForSpace(spaceId: string): EnrichedBoundScope[] {
    const rows = this.db
      .prepare(
        `SELECT s.id, s.space_id, s.account_id, a.connector_id, s.topic_id, s.scope_external_id, s.scope_name, s.scope_type, s.permissions_json, s.urgent_rules_json, s.sync_cursor, s.last_synced_at
         FROM space_scopes s
         JOIN connector_accounts a ON a.id = s.account_id
         WHERE s.space_id = ? AND (a.connector_id != 'whatsapp' OR a.id='whatsapp-local')
         ORDER BY s.rowid ASC`,
      )
      .all(spaceId) as unknown as FullScopeRow[];

    return rows.map((r) => {
      const perms = safeParseJson<{ enabled?: boolean }>(r.permissions_json, {});
      return {
        id: r.id,
        spaceId: r.space_id,
        accountId: r.account_id,
        connectorId: r.connector_id,
        topicId: r.topic_id,
        externalId: r.scope_external_id,
        name: r.scope_name,
        scopeType: r.scope_type,
        syncCursor: r.sync_cursor,
        enabled: perms.enabled !== false,
        urgentRules: safeParseJson<UrgentRuleConfig>(r.urgent_rules_json, {}),
      };
    });
  }

  listBoundScopesForAccount(accountId: string): EnrichedBoundScope[] {
    const rows = this.db
      .prepare(
        `SELECT s.id, s.space_id, s.account_id, a.connector_id, s.topic_id, s.scope_external_id, s.scope_name, s.scope_type, s.permissions_json, s.urgent_rules_json, s.sync_cursor, s.last_synced_at
         FROM space_scopes s
         JOIN connector_accounts a ON a.id = s.account_id
         WHERE s.account_id = ?
         ORDER BY s.rowid ASC`,
      )
      .all(accountId) as unknown as FullScopeRow[];

    return rows.map((r) => {
      const perms = safeParseJson<{ enabled?: boolean }>(r.permissions_json, {});
      return {
        id: r.id,
        spaceId: r.space_id,
        accountId: r.account_id,
        connectorId: r.connector_id,
        topicId: r.topic_id,
        externalId: r.scope_external_id,
        name: r.scope_name,
        scopeType: r.scope_type,
        syncCursor: r.sync_cursor,
        enabled: perms.enabled !== false,
        urgentRules: safeParseJson<UrgentRuleConfig>(r.urgent_rules_json, {}),
      };
    });
  }

  updateScopeSyncCursor(scopeId: string, cursor: string | null): void {
    this.db
      .prepare(
        `UPDATE space_scopes
         SET sync_cursor = ?, last_synced_at = ?
         WHERE id = ?`,
      )
      .run(cursor, new Date().toISOString(), scopeId);
  }

  // ---- External Events + FTS5 ----

  ingestEvents(input: {
    accountId: string;
    spaceId: string;
    scopeId: string;
    topicId: string | null;
    connectorId: string;
    events: Array<NormalizedExternalEvent & { isUrgent?: boolean }>;
  }): ExternalEventRecord[] {
    if (input.events.length === 0) return [];
    const ingestedAt = new Date().toISOString();
    const inserted: ExternalEventRecord[] = [];

    const insertEventStmt = this.db.prepare(
      `INSERT OR IGNORE INTO external_events (
        id, account_id, space_id, scope_id, topic_id, connector_id,
        external_id, event_type, author, title, body, raw_url,
        occurred_at, ingested_at, is_urgent, digested_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    );
    const insertFtsStmt = this.db.prepare(
      `INSERT INTO external_events_fts (event_id, space_id, title, body, author)
       VALUES (?, ?, ?, ?, ?)`,
    );

    this.db.exec("BEGIN");
    try {
      for (const ev of input.events) {
        const id = randomUUID();
        const isUrgent = ev.isUrgent ? 1 : 0;
        const res = insertEventStmt.run(
          id,
          input.accountId,
          input.spaceId,
          input.scopeId,
          input.topicId,
          input.connectorId,
          ev.externalId,
          ev.eventType,
          ev.author,
          ev.title ?? null,
          ev.body,
          ev.rawUrl ?? null,
          ev.occurredAt,
          ingestedAt,
          isUrgent,
        );

        if (Number(res.changes) === 1) {
          insertFtsStmt.run(
            id,
            input.spaceId,
            normalizeForFts(ev.title ?? ""),
            normalizeForFts(ev.body),
            normalizeForFts(ev.author),
          );
          inserted.push({
            id,
            accountId: input.accountId,
            spaceId: input.spaceId,
            scopeId: input.scopeId,
            topicId: input.topicId,
            connectorId: input.connectorId,
            externalId: ev.externalId,
            eventType: ev.eventType,
            author: ev.author,
            title: ev.title ?? null,
            body: ev.body,
            rawUrl: ev.rawUrl ?? null,
            occurredAt: ev.occurredAt,
            ingestedAt,
            isUrgent: isUrgent === 1,
            digestedAt: null,
          });
        }
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return inserted;
  }

  cachedWhatsAppChats(accountId: string) {
    return this.db
      .prepare("SELECT DISTINCT jid FROM whatsapp_messages WHERE account_id=? ORDER BY jid")
      .all(accountId)
      .map((row) => String(row.jid));
  }

  removeWhatsAppChats(accountId: string, chats: string[]) {
    this.db
      .prepare(
        "DELETE FROM whatsapp_messages WHERE account_id=? AND jid IN (SELECT value FROM json_each(?))",
      )
      .run(accountId, JSON.stringify(chats));
  }

  whatsappCursor(accountId: string) {
    const row = this.db
      .prepare("SELECT last_pk,anchor,initialized FROM whatsapp_sync WHERE account_id=?")
      .get(accountId);
    return {
      after: Number(row?.last_pk ?? 0),
      anchor: row?.anchor as string | undefined,
      initialized: row?.initialized === 1,
    };
  }

  // Commit the source rows, search index, per-space alerts and cursor together.
  saveWhatsAppPage(
    accountId: string,
    events: NormalizedExternalEvent[],
    state: { after: number; anchor?: string; initialized: boolean; reset?: boolean },
    urgent: (event: NormalizedExternalEvent, scope: EnrichedBoundScope) => boolean,
  ): ExternalEventRecord[] {
    const scopes = this.listBoundScopesForAccount(accountId).filter((s) => s.enabled);
    const inserted: ExternalEventRecord[] = [];
    const now = new Date().toISOString();
    this.db.exec("BEGIN");
    try {
      if (state.reset)
        this.db.prepare("DELETE FROM whatsapp_messages WHERE account_id=?").run(accountId);
      const insert = this.db.prepare(
        "INSERT INTO whatsapp_messages(id,account_id,external_id,jid,author,title,body,occurred_at,ingested_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(account_id,external_id) DO NOTHING",
      );
      const index = this.db.prepare(
        "INSERT INTO external_events_fts(event_id,space_id,title,body,author) VALUES(?,'',?,?,?)",
      );
      const alert = this.db.prepare(
        "INSERT INTO whatsapp_delivery(space_id,message_id,is_urgent) VALUES(?,?,1)",
      );
      for (const ev of events) {
        const id = "wa/" + randomUUID();
        if (
          !insert.run(
            id,
            accountId,
            ev.externalId,
            ev.scopeExternalId,
            ev.author,
            ev.title ?? null,
            ev.body,
            ev.occurredAt,
            now,
          ).changes
        )
          continue;
        index.run(
          id,
          normalizeForFts(ev.title ?? ""),
          normalizeForFts(ev.body),
          normalizeForFts(ev.author),
        );
        const targets = new Map<string, EnrichedBoundScope>();
        for (const scope of scopes) {
          if (
            scope.externalId === ev.scopeExternalId ||
            (scope.externalId === "*" && !targets.has(scope.spaceId))
          )
            targets.set(scope.spaceId, scope);
        }
        for (const [spaceId, scope] of targets) {
          const isUrgent = urgent(ev, scope);
          if (isUrgent) alert.run(spaceId, id);
          inserted.push({
            id: id + ":" + spaceId,
            accountId,
            spaceId,
            scopeId: scope.id,
            topicId: scope.topicId,
            connectorId: "whatsapp",
            externalId: ev.externalId,
            eventType: ev.eventType,
            author: ev.author,
            title: ev.title ?? null,
            body: ev.body,
            rawUrl: null,
            occurredAt: ev.occurredAt,
            ingestedAt: now,
            isUrgent,
            digestedAt: null,
          });
        }
      }
      this.db
        .prepare(
          "INSERT INTO whatsapp_sync(account_id,last_pk,anchor,initialized) VALUES(?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET last_pk=excluded.last_pk,anchor=excluded.anchor,initialized=excluded.initialized",
        )
        .run(accountId, state.after, state.anchor ?? null, state.initialized ? 1 : 0);
      this.db.exec("COMMIT");
      return inserted;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  listEvents(
    spaceId: string,
    options?: {
      eventId?: string;
      connectorId?: string;
      topicId?: string;
      onlyUrgent?: boolean;
      onlyUndigested?: boolean;
      limit?: number;
    },
  ): ExternalEventRecord[] {
    const clauses = ["space_id = ?"];
    const params: Array<string | number> = [spaceId];

    if (options?.eventId) {
      clauses.push("id = ?");
      params.push(options.eventId);
    }
    if (options?.connectorId) {
      clauses.push("connector_id = ?");
      params.push(options.connectorId);
    }
    if (options?.topicId) {
      clauses.push("topic_id = ?");
      params.push(options.topicId);
    }
    if (options?.onlyUrgent) {
      clauses.push("is_urgent = 1");
    }
    if (options?.onlyUndigested) {
      clauses.push("digested_at IS NULL");
    }

    params.push(options?.limit ?? 80);

    const rows = this.db
      .prepare(
        `SELECT id, account_id, space_id, scope_id, topic_id, connector_id, external_id, event_type, author, title, body, raw_url, occurred_at, ingested_at, is_urgent, digested_at
         FROM space_events
         WHERE ${clauses.join(" AND ")}
         ORDER BY occurred_at DESC
         LIMIT ?`,
      )
      .all(...params) as unknown as EventRow[];
    return rows.map(mapEventRow);
  }

  countUndigested(spaceId: string): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS total FROM space_events WHERE space_id = ? AND digested_at IS NULL",
      )
      .get(spaceId);
    return Number(row?.total ?? 0);
  }

  getEventStatsBySpace(
    spaceId: string,
  ): Array<{ connectorId: string; count: number; latestOccurredAt: string | null }> {
    const rows = this.db
      .prepare(
        `SELECT connector_id, COUNT(*) AS cnt, MAX(occurred_at) AS latest_at
         FROM space_events
         WHERE space_id = ?
         GROUP BY connector_id
         ORDER BY cnt DESC`,
      )
      .all(spaceId) as unknown as Array<{
      connector_id: string;
      cnt: number;
      latest_at: string | null;
    }>;

    return rows.map((r) => ({
      connectorId: r.connector_id,
      count: Number(r.cnt),
      latestOccurredAt: r.latest_at,
    }));
  }

  searchEvents(
    spaceId: string,
    query: string,
    options?: { connectorId?: string; limit?: number },
  ): ExternalEventRecord[] {
    const trimmed = query.trim();
    if (!trimmed) return this.listEvents(spaceId, options);

    const limit = options?.limit ?? 30;
    const hasSpecialSymbol = /[@#+:/._-]/.test(trimmed);

    if (!hasSpecialSymbol) {
      const matchExpr = buildFtsQuery(trimmed);
      if (matchExpr) {
        const params: Array<string | number> = [spaceId, matchExpr];
        let connectorClause = "";
        if (options?.connectorId) {
          connectorClause = "AND e.connector_id = ?";
          params.push(options.connectorId);
        }
        params.push(limit);

        const rows = this.db
          .prepare(
            `SELECT e.id, e.account_id, e.space_id, e.scope_id, e.topic_id, e.connector_id, e.external_id, e.event_type, e.author, e.title, e.body, e.raw_url, e.occurred_at, e.ingested_at, e.is_urgent, e.digested_at
             FROM external_events_fts f
             JOIN space_events e ON e.source_id = f.event_id
             WHERE e.space_id = ? AND external_events_fts MATCH ? ${connectorClause}
             ORDER BY bm25(external_events_fts), e.occurred_at DESC
             LIMIT ?`,
          )
          .all(...params) as unknown as EventRow[];
        if (rows.length > 0) {
          return rows.map(mapEventRow);
        }
      }
    }

    // Fallback LIKE search for symbols (e.g. "@", "@86191...", "#123") or FTS misses
    const likePattern = `%${trimmed.replace(/[\\%_]/g, "\\$&")}%`;
    const likeParams: Array<string | number> = [
      spaceId,
      likePattern,
      likePattern,
      likePattern,
    ];
    let likeConnectorClause = "";
    if (options?.connectorId) {
      likeConnectorClause = "AND connector_id = ?";
      likeParams.push(options.connectorId);
    }
    likeParams.push(limit);

    const likeRows = this.db
      .prepare(
        `SELECT id, account_id, space_id, scope_id, topic_id, connector_id, external_id, event_type, author, title, body, raw_url, occurred_at, ingested_at, is_urgent, digested_at
         FROM space_events
         WHERE space_id = ?
           AND (body LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\' OR COALESCE(title, '') LIKE ? ESCAPE '\\')
           ${likeConnectorClause}
         ORDER BY occurred_at DESC
         LIMIT ?`,
      )
      .all(...likeParams) as unknown as EventRow[];

    return likeRows.map(mapEventRow);
  }

  markEventsDigested(eventIds: string[]): void {
    if (eventIds.length === 0) return;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      "UPDATE external_events SET digested_at = ? WHERE id = ? AND digested_at IS NULL",
    );
    this.db.exec("BEGIN");
    try {
      const markWhatsApp = this.db.prepare(
        "INSERT INTO whatsapp_delivery (space_id,message_id,digested_at) SELECT space_id,source_id,? FROM space_events WHERE id=? AND connector_id='whatsapp' ON CONFLICT(space_id,message_id) DO UPDATE SET digested_at=COALESCE(digested_at,excluded.digested_at)",
      );
      for (const id of eventIds) {
        if (id.startsWith("wa/")) markWhatsApp.run(now, id);
        else stmt.run(now, id);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  /**
   * Rewrites numeric WhatsApp sender IDs and `@digits` mentions in already
   * ingested events once contact display names / LID mappings become known.
   */
  rewriteWhatsAppEventNames(
    accountId: string,
    contactNames: Record<string, string>,
  ): number {
    if (Object.keys(contactNames).length === 0) return 0;

    const rows = this.db
      .prepare(
        `SELECT id, '' AS space_id, author, title, body
         FROM whatsapp_messages WHERE account_id = ?`,
      )
      .all(accountId) as unknown as Array<{
      id: string;
      space_id: string;
      author: string;
      title: string | null;
      body: string;
    }>;

    const updates: Array<{
      id: string;
      spaceId: string;
      author: string;
      title: string | null;
      body: string;
    }> = [];

    for (const row of rows) {
      let nextAuthor = row.author;
      const authorSuffixMatch = /^(.* · )(\+?\d{6,20})$/.exec(row.author);
      if (authorSuffixMatch) {
        const bare = authorSuffixMatch[2]!.replace(/^\+/, "");
        const resolved = contactNames[bare];
        if (resolved) {
          nextAuthor = `${authorSuffixMatch[1]}${resolved}`;
        }
      } else if (/^\+?\d{6,20}$/.test(row.author)) {
        const resolved = contactNames[row.author.replace(/^\+/, "")];
        if (resolved) {
          nextAuthor = resolved;
        }
      }

      const nextBody = row.body.replace(
        /@(\d{6,20})\b/g,
        (full, digits: string) => {
          const resolved = contactNames[digits];
          return resolved ? `@${resolved}` : full;
        },
      );

      if (nextAuthor !== row.author || nextBody !== row.body) {
        updates.push({
          id: row.id,
          spaceId: row.space_id,
          author: nextAuthor,
          title: row.title,
          body: nextBody,
        });
      }
    }

    if (updates.length === 0) return 0;

    const updateEventStmt = this.db.prepare(
      "UPDATE whatsapp_messages SET author = ?, body = ? WHERE id = ?",
    );
    const deleteFtsStmt = this.db.prepare(
      "DELETE FROM external_events_fts WHERE event_id = ?",
    );
    const insertFtsStmt = this.db.prepare(
      `INSERT INTO external_events_fts (event_id, space_id, title, body, author)
       VALUES (?, ?, ?, ?, ?)`,
    );

    this.db.exec("BEGIN");
    try {
      for (const u of updates) {
        updateEventStmt.run(u.author, u.body, u.id);
        deleteFtsStmt.run(u.id);
        insertFtsStmt.run(
          u.id,
          u.spaceId,
          normalizeForFts(u.title ?? ""),
          normalizeForFts(u.body),
          normalizeForFts(u.author),
        );
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return updates.length;
  }

  // ---- Schedules ----

  listSchedules(spaceId?: string): SpaceScheduleRecord[] {
    const rows = spaceId
      ? (this.db
          .prepare(
            `SELECT id, space_id, name, cron_expr, timezone, kind, prompt_template, enabled, last_run_at, next_run_at
             FROM schedules
             WHERE space_id = ?
             ORDER BY rowid ASC`,
          )
          .all(spaceId) as unknown as ScheduleRow[])
      : (this.db
          .prepare(
            `SELECT id, space_id, name, cron_expr, timezone, kind, prompt_template, enabled, last_run_at, next_run_at
             FROM schedules
             ORDER BY rowid ASC`,
          )
          .all() as unknown as ScheduleRow[]);
    return rows.map(mapScheduleRow);
  }

  getSchedule(scheduleId: string): SpaceScheduleRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, space_id, name, cron_expr, timezone, kind, prompt_template, enabled, last_run_at, next_run_at
         FROM schedules
         WHERE id = ?`,
      )
      .get(scheduleId) as unknown as ScheduleRow | undefined;
    return row ? mapScheduleRow(row) : null;
  }

  ensureDefaultSchedules(spaceId: string): SpaceScheduleRecord[] {
    const existing = this.listSchedules(spaceId);
    if (existing.length > 0) return existing;

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    const defaults: Array<{
      name: string;
      cronExpr: string;
      promptTemplate: string;
    }> = [
      {
        name: "工作日早报",
        cronExpr: "30 9 * * 1-5",
        promptTemplate: "汇总昨晚至今外部数据源（GitHub / Asana / Email）增量动态，按主题归类重点与待处理事项。",
      },
      {
        name: "下班前晚报",
        cronExpr: "0 18 * * 1-5",
        promptTemplate: "盘点当日未处理外部动态、临近截止任务与当日进展，给出明日优先建议。",
      },
    ];

    for (const item of defaults) {
      this.upsertSchedule({
        spaceId,
        name: item.name,
        cronExpr: item.cronExpr,
        timezone: tz,
        kind: "digest",
        promptTemplate: item.promptTemplate,
        enabled: true,
      });
    }
    return this.listSchedules(spaceId);
  }

  upsertSchedule(input: {
    spaceId: string;
    id?: string;
    name: string;
    cronExpr: string;
    timezone?: string;
    kind?: "digest" | "custom_prompt";
    promptTemplate?: string;
    enabled?: boolean;
  }): SpaceScheduleRecord {
    const tz =
      input.timezone?.trim() ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      "Asia/Shanghai";
    const kind = input.kind ?? "digest";
    const promptTemplate =
      input.promptTemplate?.trim() ||
      "汇总当前空间所有未读外部事件，按项目主题分组呈现核心进展与待办。";
    const enabled = input.enabled !== false ? 1 : 0;

    if (input.id) {
      const existing = this.getSchedule(input.id);
      if (existing && existing.spaceId === input.spaceId) {
        this.db
          .prepare(
            `UPDATE schedules
             SET name = ?, cron_expr = ?, timezone = ?, kind = ?, prompt_template = ?, enabled = ?
             WHERE id = ?`,
          )
          .run(
            input.name.trim(),
            input.cronExpr.trim(),
            tz,
            kind,
            promptTemplate,
            enabled,
            existing.id,
          );
        return this.getSchedule(existing.id)!;
      }
    }

    const id = input.id ?? randomUUID();
    this.db
      .prepare(
        `INSERT INTO schedules (id, space_id, name, cron_expr, timezone, kind, prompt_template, enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.spaceId,
        input.name.trim(),
        input.cronExpr.trim(),
        tz,
        kind,
        promptTemplate,
        enabled,
      );
    return this.getSchedule(id)!;
  }

  toggleSchedule(
    spaceId: string,
    scheduleId: string,
    enabled: boolean,
  ): SpaceScheduleRecord | null {
    const res = this.db
      .prepare("UPDATE schedules SET enabled = ? WHERE id = ? AND space_id = ?")
      .run(enabled ? 1 : 0, scheduleId, spaceId);
    if (Number(res.changes) === 0) return null;
    return this.getSchedule(scheduleId);
  }

  deleteSchedule(spaceId: string, scheduleId: string): boolean {
    const res = this.db
      .prepare("DELETE FROM schedules WHERE id = ? AND space_id = ?")
      .run(scheduleId, spaceId);
    return Number(res.changes) > 0;
  }

  markScheduleRun(scheduleId: string, nextRunAt: string | null): void {
    this.db
      .prepare(
        "UPDATE schedules SET last_run_at = ?, next_run_at = ? WHERE id = ?",
      )
      .run(new Date().toISOString(), nextRunAt, scheduleId);
  }
}
