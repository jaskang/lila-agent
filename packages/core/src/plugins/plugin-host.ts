import type { ConnectorRegistry } from "@lila/plugins";
import type {
  ActionPreviewCard,
  ConnectorAccountView,
  DecryptedSecret,
  ExternalEventRecord,
  NormalizedExternalEvent,
  PendingItem,
  ScopeDescriptor,
  ServerEvent,
  SpaceSyncNowResult,
} from "@lila/protocol";
import type { SecretStore } from "../secrets/secret-store.js";
import type {
  EnrichedBoundScope,
  PluginRepository,
  UrgentRuleConfig,
} from "../storage/plugins.js";
import type { SpaceRepository } from "../storage/spaces.js";
import type { TaskRepository } from "../storage/tasks.js";

export interface PluginHostOptions {
  connectors: ConnectorRegistry;
  plugins: PluginRepository;
  spaces: SpaceRepository;
  tasks: TaskRepository;
  secrets: SecretStore;
  emitEvent: (event: ServerEvent) => void;
  pollIntervalMs?: number;
}

export interface ConnectorActionProposalResult {
  executed: boolean;
  output?: unknown;
  pendingItem?: PendingItem;
}

function matchesUrgentRules(
  event: NormalizedExternalEvent,
  rules: UrgentRuleConfig,
): boolean {
  const authorLower = event.author.toLowerCase();
  const textLower = `${event.title ?? ""} ${event.body}`.toLowerCase();

  for (const author of rules.authors ?? []) {
    const needle = author.trim().toLowerCase();
    if (needle && authorLower.includes(needle)) return true;
  }
  for (const kw of rules.keywords ?? []) {
    const needle = kw.trim().toLowerCase();
    if (needle && textLower.includes(needle)) return true;
  }
  return false;
}

export class PluginHost {
  private readonly connectors: ConnectorRegistry;
  private readonly plugins: PluginRepository;
  private readonly spaces: SpaceRepository;
  private readonly tasks: TaskRepository;
  private readonly secrets: SecretStore;
  private readonly emitEvent: (event: ServerEvent) => void;
  private readonly pollIntervalMs: number;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private readonly activeAuthControllers = new Map<string, AbortController>();

  constructor(options: PluginHostOptions) {
    this.connectors = options.connectors;
    this.plugins = options.plugins;
    this.spaces = options.spaces;
    this.tasks = options.tasks;
    this.secrets = options.secrets;
    this.emitEvent = options.emitEvent;
    this.pollIntervalMs = options.pollIntervalMs ?? 5 * 60 * 1000;
  }

  startPollingLoop(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      void this.syncAllSpaces();
    }, this.pollIntervalMs);
  }

  stopPollingLoop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  listAccounts(): ConnectorAccountView[] {
    return this.plugins.listAccountViews();
  }

  cancelAuth(connectorId?: string): { cancelled: number } {
    let cancelled = 0;
    if (connectorId) {
      const controller = this.activeAuthControllers.get(connectorId);
      if (controller) {
        this.activeAuthControllers.delete(connectorId);
        controller.abort();
        cancelled += 1;
      }
      return { cancelled };
    }

    for (const [id, controller] of this.activeAuthControllers.entries()) {
      this.activeAuthControllers.delete(id);
      controller.abort();
      cancelled += 1;
    }
    return { cancelled };
  }

  async startAuth(input: {
    connectorId: string;
    accountId?: string;
    displayName?: string;
    params: Record<string, unknown>;
  }): Promise<{ account: ConnectorAccountView; accounts: ConnectorAccountView[] }> {
    const connector = this.connectors.get(input.connectorId);
    if (!connector) {
      throw new Error(`未知连接器：${input.connectorId}`);
    }

    // Cancel any previous in-flight interactive OAuth for the same connector
    const prevController = this.activeAuthControllers.get(input.connectorId);
    if (prevController) {
      prevController.abort();
    }
    const controller = new AbortController();
    this.activeAuthControllers.set(input.connectorId, controller);

    let authResult;
    try {
      authResult = await connector.auth.startAuth(
        input.params,
        (progress) => {
          if (controller.signal.aborted) return;
          const p = progress.payload ?? {};
          this.emitEvent({
            kind: "event",
            type: "connector.auth_event",
            connectorId: input.connectorId,
            accountId: input.accountId ?? input.connectorId,
            eventType: progress.type,
            payload: {
              status: typeof p.status === "string" ? p.status : undefined,
              message: typeof p.message === "string" ? p.message : undefined,
              url: typeof p.url === "string" ? p.url : undefined,
              userCode: typeof p.userCode === "string" ? p.userCode : undefined,
              expiresIn:
                typeof p.expiresIn === "number" ? p.expiresIn : undefined,
              redirectUri:
                typeof p.redirectUri === "string" ? p.redirectUri : undefined,
            },
          });
        },
        controller.signal,
      );
    } finally {
      if (this.activeAuthControllers.get(input.connectorId) === controller) {
        this.activeAuthControllers.delete(input.connectorId);
      }
    }

    const saved = this.plugins.upsertAccount({
      id: input.accountId,
      connectorId: input.connectorId,
      displayName: input.displayName?.trim() || authResult.displayName,
      authState: "connected",
      meta: authResult.meta,
    });

    await this.secrets.set(saved.secretRef, JSON.stringify(authResult.secret));

    const accounts = this.plugins.listAccountViews();
    this.emitEvent({
      kind: "event",
      type: "connector.accounts.updated",
      accounts,
    });

    const { secretRef: _ignored, ...accountView } = saved;
    return { account: accountView, accounts };
  }

  async deleteAccount(accountId: string): Promise<ConnectorAccountView[]> {
    const deleted = this.plugins.deleteAccount(accountId);
    if (!deleted) {
      throw new Error(`账号不存在：${accountId}`);
    }
    await this.secrets.delete(deleted.secretRef);
    const accounts = this.plugins.listAccountViews();
    this.emitEvent({
      kind: "event",
      type: "connector.accounts.updated",
      accounts,
    });
    return accounts;
  }

  async listAccountScopes(accountId: string): Promise<{
    accountId: string;
    connectorId: string;
    scopes: ScopeDescriptor[];
  }> {
    const account = this.plugins.getAccount(accountId);
    if (!account) {
      throw new Error(`账号不存在：${accountId}`);
    }
    const connector = this.connectors.get(account.connectorId);
    if (!connector) {
      throw new Error(`连接器未注册：${account.connectorId}`);
    }
    const secret = await this.loadAccountSecret(account.secretRef);
    const beforeSnapshot = JSON.stringify(secret);
    const scopes = await connector.listScopes(secret);
    await this.persistSecretIfMutated(account.secretRef, beforeSnapshot, secret);
    return {
      accountId: account.id,
      connectorId: account.connectorId,
      scopes,
    };
  }

  async syncAllSpaces(): Promise<void> {
    for (const space of this.spaces.list()) {
      await this.syncSpace(space.id).catch(() => undefined);
    }
  }

  async syncSpace(spaceId: string): Promise<SpaceSyncNowResult> {
    const boundScopes = this.plugins
      .listBoundScopesForSpace(spaceId)
      .filter((s) => s.enabled && s.connectorId !== "local-workspace");

    // Group scopes by accountId so each connector polls once per account
    const byAccount = new Map<string, EnrichedBoundScope[]>();
    for (const sc of boundScopes) {
      const list = byAccount.get(sc.accountId) ?? [];
      list.push(sc);
      byAccount.set(sc.accountId, list);
    }

    let checkedAccounts = 0;
    let ingestedCount = 0;
    let urgentCount = 0;
    const errors: string[] = [];
    const newlyIngestedAll: ExternalEventRecord[] = [];

    for (const [accountId, scopes] of byAccount.entries()) {
      const account = this.plugins.getAccount(accountId);
      if (!account) {
        errors.push("连接账号不可用，请检查空间连接");
        continue;
      }
      const connector = this.connectors.get(account.connectorId);
      if (!connector?.ingest?.poll) continue;

      try {
        const secret = await this.loadAccountSecret(account.secretRef);
        const beforeSnapshot = JSON.stringify(secret);
        const pollRes = await connector.ingest.poll({
          secret,
          scopes,
        });
        await this.persistSecretIfMutated(account.secretRef, beforeSnapshot, secret);

        for (const [scopeId, cursor] of Object.entries(pollRes.nextCursors)) {
          this.plugins.updateScopeSyncCursor(scopeId, cursor);
        }

        const scopeByExternalId = new Map(
          scopes.map((s) => [s.externalId, s]),
        );

        // Route events to matching bound scopes with urgent rule evaluation
        const groupedByScope = new Map<
          string,
          {
            scope: EnrichedBoundScope;
            events: Array<NormalizedExternalEvent & { isUrgent: boolean }>;
          }
        >();

        for (const ev of pollRes.events) {
          const targetScope =
            scopeByExternalId.get(ev.scopeExternalId) ??
            scopeByExternalId.get("*") ??
            scopes[0];
          if (!targetScope) continue;
          const isHistory = ev.meta?.isHistory === true;
          const isUrgent = isHistory
            ? false
            : matchesUrgentRules(ev, targetScope.urgentRules);
          const bucket = groupedByScope.get(targetScope.id) ?? {
            scope: targetScope,
            events: [],
          };
          bucket.events.push({ ...ev, isUrgent });
          groupedByScope.set(targetScope.id, bucket);
        }

        for (const { scope, events } of groupedByScope.values()) {
          const inserted = this.plugins.ingestEvents({
            accountId: account.id,
            spaceId,
            scopeId: scope.id,
            topicId: scope.topicId,
            connectorId: account.connectorId,
            events,
          });
          ingestedCount += inserted.length;
          newlyIngestedAll.push(...inserted);

          for (const urgentEv of inserted.filter((e) => e.isUrgent)) {
            urgentCount += 1;
            const leadBot = this.spaces.ensureLeadBot(spaceId);
            const alertMsg = this.spaces.appendMessage({
              spaceId,
              topicId: urgentEv.topicId,
              senderType: "lead",
              senderBotId: leadBot.id,
              kind: "chat",
              content: `[高优穿透提醒 · ${connector.displayName}] ${urgentEv.author}：${urgentEv.title ? `「${urgentEv.title}」` : ""}${urgentEv.body.slice(0, 220)}`,
              meta: {
                urgentEventId: urgentEv.id,
                connectorId: urgentEv.connectorId,
                tag: "高优穿透",
              },
            });
            this.emitEvent({
              kind: "event",
              type: "message.created",
              spaceId,
              message: alertMsg,
            });
          }
        }
        checkedAccounts++;
      } catch (err) {
        errors.push(
          `${connector.displayName} (${account.displayName}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (newlyIngestedAll.length > 0) {
      this.emitEvent({
        kind: "event",
        type: "event.ingested",
        spaceId,
        events: newlyIngestedAll,
      });
    }

    return { checkedAccounts, ingestedCount, urgentCount, errors };
  }

  /**
   * Routes a real-time stream event (e.g. from the isolated WhatsApp worker)
   * strictly into spaces that explicitly bound its `scopeExternalId`.
   * Unbound personal chats are dropped silently to preserve privacy boundaries.
   */
  ingestStreamEvent(
    accountId: string,
    event: NormalizedExternalEvent,
  ): { ingestedCount: number; urgentCount: number } {
    const account = this.plugins.getAccount(accountId);
    if (!account) return { ingestedCount: 0, urgentCount: 0 };

    const connector = this.connectors.get(account.connectorId);
    const enabledAccountScopes = this.plugins
      .listBoundScopesForAccount(accountId)
      .filter((s) => s.enabled);

    // Prefer exact scope match per space; fall back to wildcard "*" scope without duplicating within the same space
    const matchingBySpace = new Map<string, EnrichedBoundScope>();
    for (const s of enabledAccountScopes) {
      if (s.externalId === event.scopeExternalId) {
        matchingBySpace.set(s.spaceId, s);
      }
    }
    for (const s of enabledAccountScopes) {
      if (s.externalId === "*" && !matchingBySpace.has(s.spaceId)) {
        matchingBySpace.set(s.spaceId, s);
      }
    }
    const matchingScopes = Array.from(matchingBySpace.values());

    let ingestedCount = 0;
    let urgentCount = 0;

    for (const scope of matchingScopes) {
      const isUrgent = matchesUrgentRules(event, scope.urgentRules);
      const inserted = this.plugins.ingestEvents({
        accountId: account.id,
        spaceId: scope.spaceId,
        scopeId: scope.id,
        topicId: scope.topicId,
        connectorId: account.connectorId,
        events: [{ ...event, isUrgent }],
      });

      if (inserted.length === 0) continue;
      ingestedCount += inserted.length;

      this.emitEvent({
        kind: "event",
        type: "event.ingested",
        spaceId: scope.spaceId,
        events: inserted,
      });

      if (isUrgent) {
        urgentCount += 1;
        const urgentEv = inserted[0]!;
        const leadBot = this.spaces.ensureLeadBot(scope.spaceId);
        const alertMsg = this.spaces.appendMessage({
          spaceId: scope.spaceId,
          topicId: urgentEv.topicId,
          senderType: "lead",
          senderBotId: leadBot.id,
          kind: "chat",
          content: `[高优穿透提醒 · ${connector?.displayName ?? account.connectorId}] ${urgentEv.author}：${urgentEv.body.slice(0, 260)}`,
          meta: {
            urgentEventId: urgentEv.id,
            connectorId: urgentEv.connectorId,
            tag: "高优穿透",
          },
        });
        this.emitEvent({
          kind: "event",
          type: "message.created",
          spaceId: scope.spaceId,
          message: alertMsg,
        });
      }
    }

    return { ingestedCount, urgentCount };
  }

  /**
   * Silently ingests historical/backfill events (e.g. WhatsApp history sync or
   * on-demand pagination) strictly for explicitly bound scopes without firing
   * urgent alert messages.
   */
  ingestHistoryEvents(
    accountId: string,
    events: NormalizedExternalEvent[],
  ): { ingestedCount: number } {
    if (events.length === 0) return { ingestedCount: 0 };
    const account = this.plugins.getAccount(accountId);
    if (!account) return { ingestedCount: 0 };

    const boundScopes = this.plugins
      .listBoundScopesForAccount(accountId)
      .filter((s) => s.enabled);
    if (boundScopes.length === 0) return { ingestedCount: 0 };

    const scopesByExternalId = new Map<string, EnrichedBoundScope[]>();
    for (const scope of boundScopes) {
      const list = scopesByExternalId.get(scope.externalId) ?? [];
      list.push(scope);
      scopesByExternalId.set(scope.externalId, list);
    }

    const grouped = new Map<
      string,
      {
        scope: EnrichedBoundScope;
        events: Array<NormalizedExternalEvent & { isUrgent: boolean }>;
      }
    >();

    const wildcardScopes = boundScopes.filter((s) => s.externalId === "*");
    for (const ev of events) {
      const exactMatches = scopesByExternalId.get(ev.scopeExternalId) ?? [];
      const matchedSpaceIds = new Set<string>();
      for (const scope of exactMatches) {
        matchedSpaceIds.add(scope.spaceId);
        const bucket = grouped.get(scope.id) ?? { scope, events: [] };
        bucket.events.push({ ...ev, isUrgent: false });
        grouped.set(scope.id, bucket);
      }
      for (const scope of wildcardScopes) {
        if (matchedSpaceIds.has(scope.spaceId)) continue;
        matchedSpaceIds.add(scope.spaceId);
        const bucket = grouped.get(scope.id) ?? { scope, events: [] };
        bucket.events.push({ ...ev, isUrgent: false });
        grouped.set(scope.id, bucket);
      }
    }

    let ingestedCount = 0;
    const insertedBySpace = new Map<string, ExternalEventRecord[]>();

    for (const { scope, events: scopedEvents } of grouped.values()) {
      const inserted = this.plugins.ingestEvents({
        accountId: account.id,
        spaceId: scope.spaceId,
        scopeId: scope.id,
        topicId: scope.topicId,
        connectorId: account.connectorId,
        events: scopedEvents,
      });
      if (inserted.length === 0) continue;
      ingestedCount += inserted.length;
      const list = insertedBySpace.get(scope.spaceId) ?? [];
      list.push(...inserted);
      insertedBySpace.set(scope.spaceId, list);
    }

    for (const [spaceId, spaceEvents] of insertedBySpace.entries()) {
      this.emitEvent({
        kind: "event",
        type: "event.ingested",
        spaceId,
        events: spaceEvents,
      });
    }

    return { ingestedCount };
  }

  /**
   * Hard security gate for all Connector Actions:
   * - Validates the connector is bound to the space.
   * - Executes `read` actions directly.
   * - Intercepts 100% of `write` / `external_send` actions into a persisted PendingItem.
   */
  async invokeAction(params: {
    spaceId: string;
    botId: string;
    connectorId: string;
    actionName: string;
    input: Record<string, unknown>;
    topicId?: string | null;
  }): Promise<ConnectorActionProposalResult> {
    const connector = this.connectors.get(params.connectorId);
    if (!connector) {
      throw new Error(`未知连接器：${params.connectorId}`);
    }
    const action = connector.actions.find((a) => a.name === params.actionName);
    if (!action) {
      const available = connector.actions
        .map((a) => `${a.name}(${a.riskLevel})`)
        .join(", ");
      throw new Error(
        `连接器 ${connector.displayName} 不支持动作「${params.actionName}」。可用动作：${available || "无"}`,
      );
    }

    const boundScopes = this.plugins
      .listBoundScopesForSpace(params.spaceId)
      .filter((s) => s.enabled && s.connectorId === params.connectorId);
    if (boundScopes.length === 0) {
      throw new Error(
        `当前空间未绑定「${connector.displayName}」数据源，禁止访问或执行该外部动作。`,
      );
    }

    const parsedInput = action.inputSchema.safeParse(params.input);
    if (!parsedInput.success) {
      throw new Error(`动作参数校验失败：${parsedInput.error.message}`);
    }

    const accountId = boundScopes[0]!.accountId;
    const account = this.plugins.getAccount(accountId);
    if (!account) {
      throw new Error(`关联外部账号不存在：${accountId}`);
    }
    const secret = await this.loadAccountSecret(account.secretRef);
    const beforeSnapshot = JSON.stringify(secret);
    const ctx = {
      accountId: account.id,
      spaceId: params.spaceId,
      secret,
      boundScopes,
    };

    if (action.riskLevel === "read") {
      const output = await action.execute(parsedInput.data, ctx);
      await this.persistSecretIfMutated(account.secretRef, beforeSnapshot, secret);
      return { executed: true, output };
    }

    // Hard gate: write / external_send MUST create a persisted PendingItem preview card
    const preview: ActionPreviewCard = action.formatPreview
      ? await action.formatPreview(parsedInput.data, ctx)
      : {
          summary: `${connector.displayName} · ${action.description}`,
          fields: Object.entries(params.input).map(([k, v]) => ({
            label: k,
            value: String(v),
          })),
          warning: "将执行外部写入操作，请人工确认。",
        };

    const editableField = preview.fields.find((f) => f.editable && f.fieldKey);
    const pendingItem = this.tasks.createPendingItem({
      spaceId: params.spaceId,
      topicId: params.topicId ?? boundScopes[0]?.topicId ?? null,
      taskId: null,
      botId: params.botId,
      kind: "action_approval",
      title: preview.summary,
      preview: {
        summary: preview.summary,
        fields: preview.fields,
        warning: preview.warning ?? "将执行外部写操作，请确认后继续。",
        connectorId: connector.id,
        connectorName: connector.displayName,
        accountId: account.id,
        accountDisplayName: account.displayName,
        actionName: action.name,
        riskLevel: action.riskLevel,
        editableFieldKey: editableField?.fieldKey ?? null,
        draft: editableField?.value ?? preview.summary,
      },
      actionPayload: {
        kind: "connector_action",
        accountId: account.id,
        connectorId: connector.id,
        actionName: action.name,
        input: parsedInput.data,
      },
    });

    this.emitEvent({
      kind: "event",
      type: "pending.updated",
      spaceId: params.spaceId,
      item: pendingItem,
    });

    const noticeMsg = this.spaces.appendMessage({
      spaceId: params.spaceId,
      topicId: pendingItem.topicId,
      senderType: "lead",
      senderBotId: params.botId,
      kind: "pending_notice",
      content: preview.summary,
      meta: {
        pendingId: pendingItem.id,
        connectorId: connector.id,
        actionName: action.name,
      },
    });
    this.emitEvent({
      kind: "event",
      type: "message.created",
      spaceId: params.spaceId,
      message: noticeMsg,
    });

    return { executed: false, pendingItem };
  }

  isConnectorActionPending(pendingId: string): boolean {
    const payload = this.tasks.getPendingActionPayload(pendingId);
    return payload?.kind === "connector_action";
  }

  async resolveConnectorPending(
    pendingId: string,
    decision: "approved" | "edited_approved" | "rejected" | "answered",
    response?: Record<string, unknown>,
  ): Promise<{ item: PendingItem; output?: unknown }> {
    const payload = this.tasks.getPendingActionPayload(pendingId);
    if (!payload || payload.kind !== "connector_action") {
      throw new Error("该待拍板项不是外部插件动作");
    }

    // Atomic SQLite lock guarantees strictly at-most-once external execution
    const { resolved, item } = this.tasks.resolvePendingAtomic(
      pendingId,
      decision,
      response,
    );
    if (!item) {
      throw new Error(`待拍板项不存在：${pendingId}`);
    }
    if (!resolved) {
      throw new Error("该外部写操作已处理，已拦截重复执行。");
    }

    if (decision === "rejected") {
      this.emitEvent({
        kind: "event",
        type: "pending.updated",
        spaceId: item.spaceId,
        item,
      });
      return { item };
    }

    // Mark as executing BEFORE broadcasting so the UI never prematurely claims "sent/succeeded"
    this.tasks.savePendingExecutionResult(pendingId, {
      status: "executing",
      updatedAt: new Date().toISOString(),
    });
    const executingItem = this.tasks.getPendingItem(pendingId) ?? item;
    this.emitEvent({
      kind: "event",
      type: "pending.updated",
      spaceId: executingItem.spaceId,
      item: executingItem,
    });

    try {
      const accountId = String(payload.accountId ?? "");
      const connectorId = String(payload.connectorId ?? "");
      const actionName = String(payload.actionName ?? "");
      const baseInput = (payload.input ?? {}) as Record<string, unknown>;

      const connector = this.connectors.get(connectorId);
      const action = connector?.actions.find((a) => a.name === actionName);
      const account = this.plugins.getAccount(accountId);
      if (!connector || !action || !account) {
        throw new Error("关联插件或外部账号已失效，无法执行动作");
      }

      // Merge user-edited preview fields when provided
      const mergedInput: Record<string, unknown> = { ...baseInput };
      if (response?.edits && typeof response.edits === "object") {
        Object.assign(mergedInput, response.edits as Record<string, unknown>);
      } else if (
        typeof response?.draft === "string" &&
        typeof item.preview.editableFieldKey === "string"
      ) {
        mergedInput[item.preview.editableFieldKey] = response.draft;
      }

      const secret = await this.loadAccountSecret(account.secretRef);
      const beforeSnapshot = JSON.stringify(secret);
      const boundScopes = this.plugins
        .listBoundScopesForSpace(item.spaceId)
        .filter((s) => s.enabled && s.connectorId === connectorId);

      const parsed = action.inputSchema.parse(mergedInput);
      const output = await action.execute(parsed, {
        accountId: account.id,
        spaceId: item.spaceId,
        secret,
        boundScopes,
      });
      await this.persistSecretIfMutated(account.secretRef, beforeSnapshot, secret);

      this.tasks.savePendingExecutionResult(pendingId, {
        status: "succeeded",
        ok: true,
        output,
        updatedAt: new Date().toISOString(),
      });
      const succeededItem = this.tasks.getPendingItem(pendingId) ?? executingItem;
      this.emitEvent({
        kind: "event",
        type: "pending.updated",
        spaceId: succeededItem.spaceId,
        item: succeededItem,
      });

      return { item: succeededItem, output };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      this.tasks.savePendingExecutionResult(pendingId, {
        status: "failed",
        ok: false,
        error: errorMessage,
        updatedAt: new Date().toISOString(),
      });
      const failedItem = this.tasks.getPendingItem(pendingId) ?? executingItem;
      this.emitEvent({
        kind: "event",
        type: "pending.updated",
        spaceId: failedItem.spaceId,
        item: failedItem,
      });
      throw err;
    }
  }

  private async loadAccountSecret(secretRef: string): Promise<DecryptedSecret> {
    const raw = await this.secrets.resolve(secretRef);
    if (!raw) {
      throw new Error("未在安全凭据存储中找到该外部账号的授权密钥，请重新授权。");
    }
    return JSON.parse(raw) as DecryptedSecret;
  }

  private async persistSecretIfMutated(
    secretRef: string,
    beforeSnapshot: string,
    secret: DecryptedSecret,
  ): Promise<void> {
    const afterSnapshot = JSON.stringify(secret);
    if (afterSnapshot !== beforeSnapshot) {
      await this.secrets.set(secretRef, afterSnapshot);
    }
  }
}
