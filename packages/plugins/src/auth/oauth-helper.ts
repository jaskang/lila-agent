import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type {
  AuthAbortSignal,
  AuthProgressEvent,
  DecryptedSecret,
} from "@lila/protocol";

export interface PkcePair {
  verifier: string;
  challenge: string;
  state: string;
}

export function generatePkcePair(): PkcePair {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const state = randomBytes(16).toString("base64url");
  return { verifier, challenge, state };
}

export interface LoopbackCallbackResult {
  code: string;
  state: string | null;
  clientId?: string;
}

export interface LoopbackServerHandle {
  redirectUri: string;
  port: number;
  waitForCallback(
    timeoutMs?: number,
    signal?: AuthAbortSignal,
  ): Promise<LoopbackCallbackResult>;
  close(): Promise<void>;
}

function renderCallbackHtml(ok: boolean, detail: string): string {
  const title = ok ? "已收到授权回调" : "授权未能完成";
  const accent = ok ? "#16a34a" : "#dc2626";
  const escapedDetail = detail
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>Lila · ${title}</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif; background: #f7f7f8; color: #171717; display: grid; place-items: center; min-height: 100vh; }
    .card { background: #fff; border: 1px solid rgba(0,0,0,0.08); border-radius: 14px; padding: 28px 32px; max-width: 420px; text-align: center; box-shadow: 0 4px 18px rgba(0,0,0,0.05); }
    .dot { width: 12px; height: 12px; border-radius: 999px; background: ${accent}; display: inline-block; margin-bottom: 12px; }
    h1 { margin: 0 0 8px; font-size: 17px; font-weight: 600; }
    p { margin: 0; font-size: 13px; color: #525252; line-height: 1.6; }
  </style>
</head>
<body>
  <div class="card">
    <div class="dot"></div>
    <h1>${title}</h1>
    <p>${escapedDetail}</p>
  </div>
  ${ok ? "<script>setTimeout(() => window.close(), 1200);</script>" : ""}
</body>
</html>`;
}

/**
 * Starts a short-lived local HTTP server on loopback (127.0.0.1 / localhost)
 * to receive an OAuth 2.0 authorization code callback.
 */
export async function startLoopbackCallbackServer(options?: {
  host?: "127.0.0.1" | "localhost";
  preferredPort?: number;
  callbackPath?: string;
  expectedState?: string;
}): Promise<LoopbackServerHandle> {
  const host = options?.host ?? "127.0.0.1";
  const bindHost = "127.0.0.1";
  const callbackPath = options?.callbackPath ?? "/oauth/callback";
  const preferredPort = options?.preferredPort ?? 0;

  let resolveCallback: ((res: LoopbackCallbackResult) => void) | null = null;
  let rejectCallback: ((err: Error) => void) | null = null;
  let settled = false;
  let queuedResult: LoopbackCallbackResult | null = null;
  let queuedError: Error | null = null;

  const server: Server = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? "/", `http://${host}`);
    if (reqUrl.pathname !== callbackPath) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }

    const error = reqUrl.searchParams.get("error");
    const errorDesc = reqUrl.searchParams.get("error_description");
    const code = reqUrl.searchParams.get("code");
    const state = reqUrl.searchParams.get("state");

    if (options?.expectedState && (state !== options.expectedState || req.method !== "GET" || settled)) {
      res.writeHead(400).end("Invalid OAuth callback");
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (error) {
      const msg = errorDesc ? `${error}: ${errorDesc}` : error;
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(renderCallbackHtml(false, `平台返回授权失败：${msg}`));
      const err = new Error(`OAuth 授权失败：${msg}`);
      if (!settled) {
        settled = true;
        if (rejectCallback) rejectCallback(err);
        else queuedError = err;
      }
      return;
    }

    if (!code) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
      res.end(renderCallbackHtml(false, "回调链接中缺少授权码（code），请返回 Lila 重试。"));
      return;
    }

    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      renderCallbackHtml(
        true,
        "已收到授权回调。请返回 Lila 查看连接结果。",
      ),
    );

    const result: LoopbackCallbackResult = { code, state, clientId: reqUrl.searchParams.get("client_id") ?? undefined };
    if (!settled) {
      settled = true;
      if (resolveCallback) resolveCallback(result);
      else queuedResult = result;
    }
  });

  const listenOnPort = (port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      const onError = (err: Error) => {
        server.off("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        server.off("error", onError);
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          reject(new Error("无法获取本地 OAuth 回调监听端口"));
          return;
        }
        resolve(addr.port);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, bindHost);
    });

  let actualPort: number;
  try {
    actualPort = await listenOnPort(preferredPort);
  } catch (err) {
    if (preferredPort !== 0) {
      // Fallback to an ephemeral port if preferred port is occupied
      actualPort = await listenOnPort(0);
    } else {
      throw err;
    }
  }

  const redirectUri = `http://${host}:${actualPort}${callbackPath}`;

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      try {
        server.close(() => resolve());
      } catch {
        resolve();
      }
    });

  const waitForCallback = (
    timeoutMs = 150_000,
    signal?: AuthAbortSignal,
  ): Promise<LoopbackCallbackResult> => {
    if (signal?.aborted) {
      return Promise.reject(new Error("授权已取消"));
    }
    if (queuedResult) return Promise.resolve(queuedResult);
    if (queuedError) return Promise.reject(queuedError);

    return new Promise<LoopbackCallbackResult>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error("授权已取消"));
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error("等待浏览器授权超时（超过 2.5 分钟），请重新点击授权。"));
      }, timeoutMs);

      signal?.addEventListener("abort", onAbort, { once: true });

      resolveCallback = (val) => {
        cleanup();
        resolve(val);
      };
      rejectCallback = (err) => {
        cleanup();
        reject(err);
      };
    });
  };

  return {
    redirectUri,
    port: actualPort,
    waitForCallback,
    close,
  };
}

export interface OAuthTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
}

export interface RunOAuthPkceConfig {
  providerLabel: string;
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret?: string;
  scope?: string;
  extraAuthParams?: Record<string, string>;
  redirectHost?: "127.0.0.1" | "localhost";
  preferredPort?: number;
  callbackPath?: string;
  timeoutMs?: number;
}

/**
 * Executes a full browser-based OAuth 2.0 Authorization Code + PKCE flow:
 * starts a local loopback callback server, emits `oauth_url` so the desktop UI
 * opens the user's default browser, waits for the callback code, and exchanges
 * it for access & refresh tokens.
 */
export async function runOAuthPkceFlow(
  config: RunOAuthPkceConfig,
  emit: (event: AuthProgressEvent) => void,
  signal?: AuthAbortSignal,
): Promise<{
  tokens: OAuthTokenResponse;
  redirectUri: string;
  expiresAt?: string;
}> {
  if (signal?.aborted) {
    throw new Error("授权已取消");
  }
  const pkce = generatePkcePair();
  const server = await startLoopbackCallbackServer({
    host: config.redirectHost ?? "127.0.0.1",
    preferredPort: config.preferredPort,
    callbackPath: config.callbackPath ?? "/oauth/callback",
  });

  try {
    const authUrl = new URL(config.authorizeUrl);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("redirect_uri", server.redirectUri);
    authUrl.searchParams.set("state", pkce.state);
    authUrl.searchParams.set("code_challenge", pkce.challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    if (config.scope) {
      authUrl.searchParams.set("scope", config.scope);
    }
    for (const [k, v] of Object.entries(config.extraAuthParams ?? {})) {
      authUrl.searchParams.set(k, v);
    }

    emit({
      type: "oauth_url",
      payload: {
        url: authUrl.toString(),
        redirectUri: server.redirectUri,
        message: `已打开 ${config.providerLabel} 授权页面，请在浏览器中完成确认…`,
      },
    });

    const callback = await server.waitForCallback(
      config.timeoutMs ?? 150_000,
      signal,
    );
    if (callback.state !== pkce.state) {
      throw new Error("OAuth 状态参数（state）校验失败，请重试。");
    }

    emit({
      type: "status",
      payload: {
        message: `正在换取 ${config.providerLabel} 访问凭据…`,
      },
    });

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.clientId,
      code: callback.code,
      redirect_uri: server.redirectUri,
      code_verifier: pkce.verifier,
    });
    if (config.clientSecret?.trim()) {
      body.set("client_secret", config.clientSecret.trim());
    }

    const tokenResp = await fetch(config.tokenUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!tokenResp.ok) {
      const errText = await tokenResp.text().catch(() => "");
      throw new Error(
        `${config.providerLabel} Token 换取失败 (${tokenResp.status}): ${errText.slice(0, 240)}`,
      );
    }

    const tokens = (await tokenResp.json()) as OAuthTokenResponse;
    if (!tokens.access_token) {
      throw new Error(`${config.providerLabel} 未返回 access_token`);
    }

    const expiresAt =
      typeof tokens.expires_in === "number" && Number.isFinite(tokens.expires_in)
        ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
        : undefined;

    return { tokens, redirectUri: server.redirectUri, expiresAt };
  } finally {
    await server.close();
  }
}

/**
 * Refreshes an expired OAuth 2.0 access token in-place on `secret`
 * (PluginHost detects mutated secrets and persists them back to OS Keychain).
 */
export async function refreshOAuthSecretIfNeeded(params: {
  secret: DecryptedSecret;
  tokenUrl: string;
  providerLabel: string;
  scope?: string;
}): Promise<string> {
  const { secret, tokenUrl, providerLabel, scope } = params;
  const currentToken = secret.token?.trim() || "";
  const refreshToken = secret.refreshToken?.trim() || "";
  const expiresAtMs = secret.expiresAt ? Date.parse(secret.expiresAt) : NaN;

  // Still valid with >= 2 minutes of headroom, or not an expiring OAuth secret
  if (
    currentToken &&
    (!refreshToken ||
      !Number.isFinite(expiresAtMs) ||
      expiresAtMs - Date.now() > 120_000)
  ) {
    return currentToken;
  }

  if (!refreshToken) {
    return currentToken;
  }

  const clientId = secret.oauthClientId?.trim();
  if (!clientId) {
    return currentToken;
  }

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: clientId,
    refresh_token: refreshToken,
  });
  if (secret.oauthClientSecret?.trim()) {
    body.set("client_secret", secret.oauthClientSecret.trim());
  }
  if (scope) {
    body.set("scope", scope);
  }

  const resp = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new Error(
      `${providerLabel} OAuth 凭据自动续期失败 (${resp.status})，请重新授权：${errText.slice(0, 180)}`,
    );
  }

  const tokens = (await resp.json()) as OAuthTokenResponse;
  if (!tokens.access_token) {
    throw new Error(`${providerLabel} 续期响应缺少 access_token`);
  }

  secret.token = tokens.access_token;
  if (tokens.refresh_token) {
    secret.refreshToken = tokens.refresh_token;
  }
  if (typeof tokens.expires_in === "number" && Number.isFinite(tokens.expires_in)) {
    secret.expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
  }

  return tokens.access_token;
}
