import type {
  ClientCommand,
  MessageAttachment,
  ServerEvent,
  ServerFrame,
} from "@lila/protocol";

export type CoreConnectionState = "connecting" | "connected" | "reconnecting" | "standalone";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type ClientCommandInput = DistributiveOmit<ClientCommand, "reqId">;

interface PendingRequest {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

type EventListener = (event: ServerEvent) => void;
type StatusListener = (status: CoreConnectionState) => void;

class CoreClient {
  private ws: WebSocket | null = null;
  private status: CoreConnectionState = "standalone";
  private wsUrl: string | null = null;
  private token: string | null = null;
  private reqCounter = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private stopped = true;

  private readonly pending = new Map<string, PendingRequest>();
  private readonly eventListeners = new Set<EventListener>();
  private readonly statusListeners = new Set<StatusListener>();

  getStatus(): CoreConnectionState {
    return this.status;
  }

  getUrl(): string | null {
    return this.wsUrl;
  }

  getHttpBaseUrl(): string | null {
    if (!this.wsUrl) return null;
    if (this.wsUrl.startsWith("ws://")) {
      return `http://${this.wsUrl.slice("ws://".length)}`.replace(/\/+$/, "");
    }
    if (this.wsUrl.startsWith("wss://")) {
      return `https://${this.wsUrl.slice("wss://".length)}`.replace(/\/+$/, "");
    }
    return this.wsUrl.replace(/\/+$/, "");
  }

  getAttachmentUrl(
    attachmentId: string,
    options?: { download?: boolean },
  ): string | null {
    const base = this.getHttpBaseUrl();
    if (!base || !this.token) return null;
    const params = new URLSearchParams({ token: this.token });
    if (options?.download) params.set("download", "1");
    return `${base}/api/attachments/${encodeURIComponent(attachmentId)}?${params.toString()}`;
  }

  async uploadAttachment(spaceId: string, file: File): Promise<MessageAttachment> {
    const base = this.getHttpBaseUrl();
    if (!base || !this.token) {
      throw new Error("本地 Core 尚未连接");
    }
    const url = `${base}/api/spaces/${encodeURIComponent(spaceId)}/attachments`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": file.type || "application/octet-stream",
        "X-File-Name": encodeURIComponent(file.name || "attachment"),
      },
      body: file,
    });
    const payload = (await response.json().catch(() => null)) as
      | { ok?: boolean; attachment?: MessageAttachment; error?: string }
      | null;
    if (!response.ok || !payload?.ok || !payload.attachment) {
      throw new Error(payload?.error || `上传失败（HTTP ${response.status}）`);
    }
    return payload.attachment;
  }

  async deleteAttachment(attachmentId: string): Promise<void> {
    const base = this.getHttpBaseUrl();
    if (!base || !this.token) return;
    const url = `${base}/api/attachments/${encodeURIComponent(attachmentId)}`;
    await fetch(url, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${this.token}`,
      },
    }).catch(() => undefined);
  }

  onEvent(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  connect(wsUrl: string, token: string): void {
    this.stopped = false;
    this.wsUrl = wsUrl;
    this.token = token;
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  disconnect(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectAllPending(new Error("Core connection closed"));
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    this.setStatus("standalone");
  }

  request<T = unknown>(command: ClientCommandInput, timeoutMs = 30000): Promise<T> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("本地 Core 尚未连接"));
    }

    const reqId = `req-${Date.now()}-${++this.reqCounter}`;
    const payload = { ...command, reqId };

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`请求超时：${command.type}`));
      }, timeoutMs);

      this.pending.set(reqId, {
        resolve: (data) => resolve(data as T),
        reject,
        timer,
      });

      try {
        this.ws?.send(JSON.stringify(payload));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(reqId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private setStatus(next: CoreConnectionState): void {
    if (this.status === next) return;
    this.status = next;
    for (const listener of this.statusListeners) {
      listener(next);
    }
  }

  private openSocket(): void {
    if (this.stopped || !this.wsUrl || !this.token) return;
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }

    this.setStatus(this.reconnectAttempt > 0 ? "reconnecting" : "connecting");
    const socket = new WebSocket(this.wsUrl, [`lila.${this.token}`]);
    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || this.stopped) return;
      this.reconnectAttempt = 0;
      this.setStatus("connected");
    };

    socket.onmessage = (msg) => {
      if (this.ws !== socket || this.stopped) return;
      let frame: ServerFrame;
      try {
        frame = JSON.parse(String(msg.data)) as ServerFrame;
      } catch {
        return;
      }

      if (frame.kind === "response") {
        const entry = this.pending.get(frame.reqId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(frame.reqId);
        if (frame.ok) {
          entry.resolve(frame.data);
        } else {
          entry.reject(new Error(frame.error.message || frame.error.code));
        }
        return;
      }

      if (frame.kind === "event") {
        for (const listener of this.eventListeners) {
          listener(frame);
        }
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.rejectAllPending(new Error("与本地 Core 的连接已断开"));
      if (this.stopped) {
        this.setStatus("standalone");
        return;
      }
      this.setStatus("reconnecting");
      const delayMs = Math.min(5000, 800 * 2 ** this.reconnectAttempt);
      this.reconnectAttempt += 1;
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.openSocket();
      }, delayMs);
    };
  }

  private rejectAllPending(error: Error): void {
    for (const [reqId, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(error);
      this.pending.delete(reqId);
    }
  }
}

export const coreClient = new CoreClient();
