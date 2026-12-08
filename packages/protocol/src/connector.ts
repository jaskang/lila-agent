import type { z } from "zod";

export type AuthMode = "qr_code" | "oauth" | "credentials" | "local_path";
export type ActionRiskLevel = "read" | "write" | "external_send";
export type IngestMode = "poll" | "stream" | "none";

export interface ScopeDescriptor {
  externalId: string;
  name: string;
  scopeType: string;
  meta?: Record<string, unknown>;
}

export interface BoundScope {
  id: string;
  spaceId: string;
  accountId: string;
  topicId: string | null;
  externalId: string;
  name: string;
  scopeType: string;
  syncCursor: string | null;
}

export interface NormalizedExternalEvent {
  externalId: string;
  scopeExternalId: string;
  eventType: string;
  author: string;
  title?: string;
  body: string;
  rawUrl?: string;
  occurredAt: string;
  meta?: Record<string, unknown>;
}

export interface ActionPreviewField {
  label: string;
  value: string;
  editable?: boolean;
  fieldKey?: string;
}

export interface ActionPreviewCard {
  summary: string;
  fields: ActionPreviewField[];
  warning?: string;
}

export type DecryptedSecret = Record<string, string>;

export interface AuthProgressEvent {
  type: "qr" | "device_code" | "oauth_url" | "status";
  payload: Record<string, unknown>;
}

export interface AuthResult {
  displayName: string;
  secret: DecryptedSecret;
  meta?: Record<string, unknown>;
}

export interface ActionContext {
  accountId: string;
  spaceId: string;
  secret: DecryptedSecret;
  boundScopes: BoundScope[];
}

export interface ConnectorAction<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  riskLevel: ActionRiskLevel;
  inputSchema: z.ZodType<TInput>;
  formatPreview?: (input: TInput, ctx: ActionContext) => Promise<ActionPreviewCard>;
  execute: (input: TInput, ctx: ActionContext) => Promise<TOutput>;
}

export interface AuthAbortSignal {
  readonly aborted: boolean;
  addEventListener(
    type: "abort",
    listener: () => void,
    options?: { once?: boolean },
  ): void;
  removeEventListener(type: "abort", listener: () => void): void;
}

export interface ConnectorDefinition {
  id: string;
  displayName: string;
  description: string;
  authMode: AuthMode;
  ingestMode: IngestMode;
  isolatedWorker?: boolean;
  auth: {
    startAuth(
      params: Record<string, unknown>,
      emit: (event: AuthProgressEvent) => void,
      signal?: AuthAbortSignal,
    ): Promise<AuthResult>;
    testConnection(
      secret: DecryptedSecret,
    ): Promise<{ ok: boolean; displayName?: string; error?: string }>;
  };
  listScopes(secret: DecryptedSecret): Promise<ScopeDescriptor[]>;
  ingest?: {
    poll?(params: {
      secret: DecryptedSecret;
      scopes: BoundScope[];
    }): Promise<{ events: NormalizedExternalEvent[]; nextCursors: Record<string, string> }>;
    startStream?(params: {
      secret: DecryptedSecret;
      scopes: BoundScope[];
      onEvent: (event: NormalizedExternalEvent) => void;
      onStatusChange: (
        status: "connected" | "reconnecting" | "reauth_required",
        detail?: string,
      ) => void;
    }): Promise<{ stop(): Promise<void> }>;
  };
  actions: ConnectorAction[];
  promptHint?: string;
}
