import type { NormalizedExternalEvent } from "@lila/protocol";

export type ParentToWorkerMessage =
  | {
      type: "start";
      accountId: string;
      authDir: string;
    }
  | {
      type: "ping";
      ts: number;
    }
  | {
      type: "rpc";
      reqId: string;
      method:
        | "list_chats"
        | "send_message"
        | "get_recent_messages"
        | "fetch_older_history"
        | "logout";
      params?: Record<string, unknown>;
    }
  | {
      type: "stop";
    };

export type WorkerAuthState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "reauth_required"
  | "error";

export type WorkerToParentMessage =
  | {
      type: "ready";
    }
  | {
      type: "pong";
      ts: number;
    }
  | {
      type: "qr";
      qrText: string;
      qrDataUrl: string;
    }
  | {
      type: "status";
      authState: WorkerAuthState;
      displayName?: string;
      detail?: string;
      selfInfo?: {
        name?: string;
        phone?: string;
        lid?: string;
      };
    }
  | {
      type: "contacts_updated";
      contactNames: Record<string, string>;
      canonicalAliases?: Record<string, string>;
      selfInfo?: {
        name?: string;
        phone?: string;
        lid?: string;
      };
    }
  | {
      type: "incoming_event";
      event: NormalizedExternalEvent;
    }
  | {
      type: "history_events";
      events: NormalizedExternalEvent[];
    }
  | {
      type: "rpc_response";
      reqId: string;
      ok: boolean;
      data?: unknown;
      error?: string;
    };
