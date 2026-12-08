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
      method: "list_chats" | "send_message" | "logout";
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
    }
  | {
      type: "incoming_event";
      event: NormalizedExternalEvent;
    }
  | {
      type: "rpc_response";
      reqId: string;
      ok: boolean;
      data?: unknown;
      error?: string;
    };
