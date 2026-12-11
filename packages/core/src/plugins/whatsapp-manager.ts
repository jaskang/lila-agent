import { rmSync } from "node:fs";
import { join } from "node:path";
import {
  getWhatsAppWorkerEntryPath,
  registerWhatsAppRuntimeBridge,
  type WhatsAppFetchOlderResult,
  type WhatsAppRecentMessagesResult,
  type WorkerToParentMessage,
} from "@lila/plugins";
import type {
  ConnectorAccountView,
  NormalizedExternalEvent,
  ScopeDescriptor,
  ServerEvent,
} from "@lila/protocol";
import type { SecretStore } from "../secrets/secret-store.js";
import type { PluginRepository } from "../storage/plugins.js";
import { IsolatedPluginWorker } from "./isolated-worker.js";
import type { PluginHost } from "./plugin-host.js";

export interface WhatsAppWorkerManagerOptions {
  dataDir: string;
  plugins: PluginRepository;
  pluginHost: PluginHost;
  secrets: SecretStore;
  emitEvent: (event: ServerEvent) => void;
  workerEntryPath?: string;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
  baseRestartDelayMs?: number;
}

export class WhatsAppWorkerManager {
  private readonly dataDir: string;
  private readonly plugins: PluginRepository;
  private readonly pluginHost: PluginHost;
  private readonly secrets: SecretStore;
  private readonly emitEvent: (event: ServerEvent) => void;
  private readonly workerEntryPath: string;
  private readonly heartbeatIntervalMs?: number;
  private readonly heartbeatTimeoutMs?: number;
  private readonly baseRestartDelayMs?: number;
  private readonly workers = new Map<string, IsolatedPluginWorker>();

  constructor(options: WhatsAppWorkerManagerOptions) {
    this.dataDir = options.dataDir;
    this.plugins = options.plugins;
    this.pluginHost = options.pluginHost;
    this.secrets = options.secrets;
    this.emitEvent = options.emitEvent;
    this.workerEntryPath =
      options.workerEntryPath ?? getWhatsAppWorkerEntryPath();
    this.heartbeatIntervalMs = options.heartbeatIntervalMs;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs;
    this.baseRestartDelayMs = options.baseRestartDelayMs;

    registerWhatsAppRuntimeBridge({
      listChats: (accountId) => this.listChats(accountId),
      getRecentMessages: (accountId, params) =>
        this.getRecentMessages(accountId, params),
      listStoredMessages: (spaceId, params) =>
        Promise.resolve(this.listStoredMessages(spaceId, params)),
      fetchOlderHistory: (accountId, params) =>
        this.fetchOlderHistory(accountId, params),
      sendMessage: (accountId, params) => this.sendMessage(accountId, params),
      resolveCanonicalJid: (accountId, jid) =>
        this.resolveCanonicalJid(accountId, jid),
    });
  }

  startSavedAccounts(): void {
    const accounts = this.plugins
      .listAccounts()
      .filter(
        (acc) =>
          acc.connectorId === "whatsapp" && acc.authState === "connected",
      );
    for (const acc of accounts) {
      void this.ensureWorkerRunning(acc.id);
    }
  }

  async connect(input?: {
    accountId?: string;
    resetAuth?: boolean;
  }): Promise<{ account: ConnectorAccountView; accounts: ConnectorAccountView[] }> {
    const existing =
      (input?.accountId ? this.plugins.getAccount(input.accountId) : null) ??
      this.plugins.listAccounts().find((a) => a.connectorId === "whatsapp");

    const account = this.plugins.upsertAccount({
      id: existing?.id ?? "whatsapp-personal",
      connectorId: "whatsapp",
      displayName: existing?.displayName ?? "WhatsApp（等待扫码）",
      authState: existing?.authState ?? "reauth_required",
      meta: existing?.meta ?? {},
    });

    await this.secrets.set(
      account.secretRef,
      JSON.stringify({ accountId: account.id }),
    );

    const authDir = this.resolveAuthDir(account.id);
    if (input?.resetAuth) {
      await this.stopWorker(account.id);
      rmSync(authDir, { recursive: true, force: true });
    }

    await this.stopWorker(account.id);
    this.ensureWorkerRunning(account.id);

    const accounts = this.plugins.listAccountViews();
    this.emitEvent({
      kind: "event",
      type: "connector.accounts.updated",
      accounts,
    });

    const { secretRef: _ignored, ...accountView } = account;
    return { account: accountView, accounts };
  }

  async disconnect(accountId: string, logout = false): Promise<void> {
    const worker = this.workers.get(accountId);
    if (worker && logout) {
      await worker.rpc("logout").catch(() => undefined);
    }
    await this.stopWorker(accountId);

    if (logout) {
      rmSync(this.resolveAuthDir(accountId), { recursive: true, force: true });
    }

    const existing = this.plugins.getAccount(accountId);
    if (existing) {
      this.plugins.upsertAccount({
        id: existing.id,
        connectorId: "whatsapp",
        displayName: existing.displayName,
        authState: "reauth_required",
        meta: existing.meta,
      });
      this.emitEvent({
        kind: "event",
        type: "connector.status_changed",
        accountId,
        connectorId: "whatsapp",
        authState: "reauth_required",
        detail: logout ? "已退出 WhatsApp 登录" : "已断开长连接",
      });
      this.emitEvent({
        kind: "event",
        type: "connector.accounts.updated",
        accounts: this.plugins.listAccountViews(),
      });
    }
  }

  async stopAll(): Promise<void> {
    const ids = Array.from(this.workers.keys());
    await Promise.all(ids.map((id) => this.stopWorker(id)));
  }

  async listChats(accountId: string): Promise<ScopeDescriptor[]> {
    const worker = this.workers.get(accountId);
    if (!worker || !worker.isRunning()) {
      return [];
    }
    return worker.rpc<ScopeDescriptor[]>("list_chats");
  }

  async getRecentMessages(
    accountId: string,
    params: { jids: string[]; limit?: number },
  ): Promise<WhatsAppRecentMessagesResult> {
    const worker = this.workers.get(accountId);
    if (!worker || !worker.isRunning()) {
      return { events: [], anchors: {} };
    }
    return worker.rpc<WhatsAppRecentMessagesResult>(
      "get_recent_messages",
      params,
    );
  }

  listStoredMessages(
    spaceId: string,
    params: { jids: string[]; limit?: number },
  ): NormalizedExternalEvent[] {
    const allowedSet = new Set(params.jids);
    const scopes = this.plugins
      .listBoundScopesForSpace(spaceId)
      .filter((s) => s.connectorId === "whatsapp");
    const jidByScopeId = new Map(scopes.map((s) => [s.id, s.externalId]));

    const limit = params.limit ?? 50;
    const rows = this.plugins.listEvents(spaceId, {
      connectorId: "whatsapp",
      limit: Math.max(limit * 4, 200),
    });

    const matched: NormalizedExternalEvent[] = [];
    for (const row of rows) {
      const scopeExternalId = row.scopeId
        ? jidByScopeId.get(row.scopeId)
        : undefined;
      const jid =
        (scopeExternalId && scopeExternalId !== "*" ? scopeExternalId : undefined) ??
        extractJidFromExternalId(row.externalId);
      if (!jid || (allowedSet.size > 0 && !allowedSet.has(jid))) continue;
      matched.push({
        externalId: row.externalId,
        scopeExternalId: jid,
        eventType: row.eventType,
        author: row.author,
        title: row.title ?? undefined,
        body: row.body,
        occurredAt: row.occurredAt,
      });
    }

    return matched
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
      .slice(-limit);
  }

  async fetchOlderHistory(
    accountId: string,
    params: { spaceId: string; jid: string; count?: number },
  ): Promise<WhatsAppFetchOlderResult> {
    const worker = this.workers.get(accountId);
    if (!worker || !worker.isRunning()) {
      throw new Error("WhatsApp 独立长连接子进程未运行，请先重新连接。");
    }

    // Fallback anchor from persisted SQLite events in case Core restarted
    const stored = this.listStoredMessages(params.spaceId, {
      jids: [params.jid],
      limit: 200,
    });
    const oldestStored = stored[0];
    const oldestMsgId = oldestStored
      ? extractMessageIdFromExternalId(oldestStored.externalId)
      : undefined;
    const oldestTimestampMs = oldestStored
      ? Date.parse(oldestStored.occurredAt)
      : undefined;

    const result = await worker.rpc<WhatsAppFetchOlderResult>(
      "fetch_older_history",
      {
        jid: params.jid,
        count: params.count ?? 30,
        ...(oldestMsgId &&
        typeof oldestTimestampMs === "number" &&
        Number.isFinite(oldestTimestampMs)
          ? {
              oldestMsgId,
              oldestMsgFromMe: oldestStored?.author.endsWith(" · 我") || oldestStored?.author === "我",
              oldestTimestampMs,
            }
          : {}),
      },
    );

    if (result.events.length > 0) {
      this.pluginHost.ingestHistoryEvents(accountId, result.events);
    }

    return result;
  }

  async sendMessage(
    accountId: string,
    params: { jid: string; text: string },
  ): Promise<{ jid: string; messageId: string | null }> {
    const worker = this.workers.get(accountId);
    if (!worker || !worker.isRunning()) {
      throw new Error("WhatsApp 独立长连接子进程未运行，请先重新连接。");
    }
    return worker.rpc<{ jid: string; messageId: string | null }>(
      "send_message",
      params,
    );
  }

  private resolveAuthDir(accountId: string): string {
    return join(this.dataDir, "whatsapp-auth", accountId);
  }

  private ensureWorkerRunning(accountId: string): void {
    if (this.workers.has(accountId)) return;

    const worker = new IsolatedPluginWorker({
      workerEntryPath: this.workerEntryPath,
      accountId,
      authDir: this.resolveAuthDir(accountId),
      heartbeatIntervalMs: this.heartbeatIntervalMs,
      heartbeatTimeoutMs: this.heartbeatTimeoutMs,
      baseRestartDelayMs: this.baseRestartDelayMs,
      onMessage: (msg) => this.handleWorkerMessage(accountId, msg),
      onRestartScheduled: (attempt, delayMs, reason) => {
        this.emitEvent({
          kind: "event",
          type: "connector.status_changed",
          accountId,
          connectorId: "whatsapp",
          authState: "reconnecting",
          detail: `独立子进程异常重启中（第 ${attempt} 次，${Math.round(delayMs / 1000)}s 后 · ${reason}）`,
        });
      },
    });

    this.workers.set(accountId, worker);
    worker.start();
  }

  private async stopWorker(accountId: string): Promise<void> {
    const worker = this.workers.get(accountId);
    if (!worker) return;
    this.workers.delete(accountId);
    await worker.stop();
  }

  private handleWorkerMessage(
    accountId: string,
    msg: WorkerToParentMessage,
  ): void {
    if (msg.type === "qr") {
      this.emitEvent({
        kind: "event",
        type: "connector.auth_event",
        connectorId: "whatsapp",
        accountId,
        eventType: "qr",
        payload: {
          qrDataUrl: msg.qrDataUrl,
          qrText: msg.qrText,
          message: "请打开手机 WhatsApp → 已关联设备 → 扫描此二维码",
        },
      });
      return;
    }

    if (msg.type === "status") {
      const existing = this.plugins.getAccount(accountId);
      const mappedDbState: "connected" | "reauth_required" | "error" =
        msg.authState === "connected"
          ? "connected"
          : msg.authState === "reauth_required"
            ? "reauth_required"
            : msg.authState === "error"
              ? "error"
              : existing?.authState ?? "reauth_required";

      if (existing) {
        this.plugins.upsertAccount({
          id: existing.id,
          connectorId: "whatsapp",
          displayName: msg.displayName ?? existing.displayName,
          authState: mappedDbState,
          meta: {
            ...existing.meta,
            lastDetail: msg.detail ?? null,
            ...(msg.selfInfo?.name ? { selfName: msg.selfInfo.name } : {}),
            ...(msg.selfInfo?.phone ? { selfPhone: msg.selfInfo.phone } : {}),
            ...(msg.selfInfo?.lid ? { selfLid: msg.selfInfo.lid } : {}),
          },
        });
      }

      this.emitEvent({
        kind: "event",
        type: "connector.status_changed",
        accountId,
        connectorId: "whatsapp",
        authState:
          msg.authState === "connecting" ? "reconnecting" : msg.authState,
        detail: msg.detail,
      });

      this.emitEvent({
        kind: "event",
        type: "connector.auth_event",
        connectorId: "whatsapp",
        accountId,
        eventType:
          msg.authState === "connected"
            ? "connected"
            : msg.authState === "error"
              ? "error"
              : "status",
        payload: {
          status: msg.authState,
          message: msg.detail,
          displayName: msg.displayName,
        },
      });

      this.emitEvent({
        kind: "event",
        type: "connector.accounts.updated",
        accounts: this.plugins.listAccountViews(),
      });
      return;
    }

    if (msg.type === "incoming_event") {
      this.pluginHost.ingestStreamEvent(
        accountId,
        this.normalizeEventScopeJid(accountId, msg.event),
      );
      return;
    }

    if (msg.type === "history_events") {
      this.pluginHost.ingestHistoryEvents(
        accountId,
        msg.events.map((ev) => this.normalizeEventScopeJid(accountId, ev)),
      );
      return;
    }

    if (msg.type === "contacts_updated") {
      const existing = this.plugins.getAccount(accountId);
      const prevMap =
        existing?.meta &&
        typeof existing.meta.contactNames === "object" &&
        existing.meta.contactNames !== null
          ? (existing.meta.contactNames as Record<string, string>)
          : {};
      const mergedMap: Record<string, string> = { ...prevMap };
      for (const [k, v] of Object.entries(msg.contactNames)) {
        const existingName = mergedMap[k];
        const isIncomingPhoneFallback = /^\+\d{6,20}$/.test(v.trim());
        const hasRealExistingName =
          Boolean(existingName) && !/^\+?\d{6,20}$/.test(existingName!.trim());
        // Never overwrite a real contact/user alias with a numeric phone fallback
        if (isIncomingPhoneFallback && hasRealExistingName) continue;
        mergedMap[k] = v;
      }

      const prevAliases =
        existing?.meta &&
        typeof existing.meta.canonicalAliases === "object" &&
        existing.meta.canonicalAliases !== null
          ? (existing.meta.canonicalAliases as Record<string, string>)
          : {};
      const mergedAliases: Record<string, string> = {
        ...prevAliases,
        ...(msg.canonicalAliases ?? {}),
      };

      if (existing) {
        this.plugins.upsertAccount({
          id: existing.id,
          connectorId: "whatsapp",
          displayName: existing.displayName,
          authState: existing.authState,
          meta: {
            ...existing.meta,
            contactNames: mergedMap,
            ...(Object.keys(mergedAliases).length > 0
              ? { canonicalAliases: mergedAliases }
              : {}),
            ...(msg.selfInfo?.name ? { selfName: msg.selfInfo.name } : {}),
            ...(msg.selfInfo?.phone ? { selfPhone: msg.selfInfo.phone } : {}),
            ...(msg.selfInfo?.lid ? { selfLid: msg.selfInfo.lid } : {}),
          },
        });
        this.emitEvent({
          kind: "event",
          type: "connector.accounts.updated",
          accounts: this.plugins.listAccountViews(),
        });
      }

      if (Object.keys(mergedAliases).length > 0) {
        const consolidated = this.plugins.consolidateWhatsAppAliasScopes(
          accountId,
          mergedAliases,
          mergedMap,
        );
        for (const rem of consolidated.removed) {
          this.emitEvent({
            kind: "event",
            type: "scope.removed",
            spaceId: rem.spaceId,
            scopeId: rem.scopeId,
          });
        }
        for (const scope of consolidated.updated) {
          this.emitEvent({
            kind: "event",
            type: "scope.updated",
            spaceId: scope.spaceId,
            scope,
          });
        }
      }

      this.plugins.rewriteWhatsAppEventNames(accountId, mergedMap);
    }
  }

  private resolveCanonicalJid(accountId: string, jid: string): string {
    const trimmed = jid.trim();
    if (!trimmed) return trimmed;
    const account = this.plugins.getAccount(accountId);
    const aliasMap =
      account?.meta &&
      typeof account.meta.canonicalAliases === "object" &&
      account.meta.canonicalAliases !== null
        ? (account.meta.canonicalAliases as Record<string, string>)
        : null;
    if (!aliasMap) return trimmed;
    return aliasMap[trimmed] ?? trimmed;
  }

  private normalizeEventScopeJid(
    accountId: string,
    event: NormalizedExternalEvent,
  ): NormalizedExternalEvent {
    const canonicalJid = this.resolveCanonicalJid(accountId, event.scopeExternalId);
    if (!canonicalJid || canonicalJid === event.scopeExternalId) return event;

    const msgId = extractMessageIdFromExternalId(event.externalId);
    return {
      ...event,
      scopeExternalId: canonicalJid,
      externalId: msgId ? `wa:${canonicalJid}:${msgId}` : event.externalId,
      meta: {
        ...(event.meta ?? {}),
        jid: canonicalJid,
        rawJid: event.scopeExternalId,
      },
    };
  }
}

function extractJidFromExternalId(externalId: string): string | null {
  if (!externalId.startsWith("wa:")) return null;
  const secondColon = externalId.indexOf(":", 3);
  if (secondColon <= 3) return null;
  return externalId.slice(3, secondColon);
}

function extractMessageIdFromExternalId(externalId: string): string | undefined {
  if (!externalId.startsWith("wa:")) return undefined;
  const secondColon = externalId.indexOf(":", 3);
  if (secondColon <= 3 || secondColon + 1 >= externalId.length) return undefined;
  return externalId.slice(secondColon + 1);
}
