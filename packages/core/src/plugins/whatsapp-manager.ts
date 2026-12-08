import { rmSync } from "node:fs";
import { join } from "node:path";
import {
  getWhatsAppWorkerEntryPath,
  registerWhatsAppRuntimeBridge,
  type WorkerToParentMessage,
} from "@lila/plugins";
import type {
  ConnectorAccountView,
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
      sendMessage: (accountId, params) => this.sendMessage(accountId, params),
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
      this.pluginHost.ingestStreamEvent(accountId, msg.event);
    }
  }
}
