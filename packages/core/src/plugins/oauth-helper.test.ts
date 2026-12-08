import { createServer } from "node:http";
import {
  refreshOAuthSecretIfNeeded,
  runOAuthPkceFlow,
} from "@lila/plugins";
import type { AuthProgressEvent, DecryptedSecret } from "@lila/protocol";
import { describe, expect, it } from "vitest";

describe("OAuth 2.0 PKCE loopback engine & token refresh", () => {
  it("completes browser PKCE callback exchange and refreshes expiring tokens in place", async () => {
    let seenCodeChallenge = "";
    let seenCodeVerifier = "";
    let refreshCount = 0;

    // Local mock OAuth authorization & token server
    const oauthServer = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/token" && req.method === "POST") {
        let raw = "";
        req.on("data", (chunk) => {
          raw += chunk;
        });
        req.on("end", () => {
          const params = new URLSearchParams(raw);
          const grantType = params.get("grant_type");
          if (grantType === "authorization_code") {
            seenCodeVerifier = params.get("code_verifier") ?? "";
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                access_token: "acc-token-1",
                refresh_token: "ref-token-1",
                expires_in: 3600,
              }),
            );
            return;
          }
          if (grantType === "refresh_token") {
            refreshCount += 1;
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                access_token: "acc-token-2",
                refresh_token: "ref-token-2",
                expires_in: 3600,
              }),
            );
            return;
          }
          res.writeHead(400);
          res.end();
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => oauthServer.listen(0, "127.0.0.1", resolve));
    const addr = oauthServer.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const progressEvents: AuthProgressEvent[] = [];
      const flowPromise = runOAuthPkceFlow(
        {
          providerLabel: "MockSaaS",
          authorizeUrl: `http://127.0.0.1:${port}/authorize`,
          tokenUrl: `http://127.0.0.1:${port}/token`,
          clientId: "client-123",
          scope: "read write",
          redirectHost: "127.0.0.1",
          preferredPort: 0,
        },
        (ev) => {
          progressEvents.push(ev);
          if (ev.type === "oauth_url" && typeof ev.payload.url === "string") {
            const authUrl = new URL(ev.payload.url);
            seenCodeChallenge = authUrl.searchParams.get("code_challenge") ?? "";
            const redirectUri = authUrl.searchParams.get("redirect_uri")!;
            const state = authUrl.searchParams.get("state")!;
            // Simulate browser completing consent and redirecting back to loopback
            void fetch(
              `${redirectUri}?code=mock-code-xyz&state=${encodeURIComponent(state)}`,
            );
          }
        },
      );

      const result = await flowPromise;
      expect(result.tokens.access_token).toBe("acc-token-1");
      expect(result.tokens.refresh_token).toBe("ref-token-1");
      expect(seenCodeChallenge.length).toBeGreaterThan(20);
      expect(seenCodeVerifier.length).toBeGreaterThan(20);
      expect(progressEvents.some((e) => e.type === "oauth_url")).toBe(true);

      // Simulate near-expiry token and verify automatic in-place refresh
      const secret: DecryptedSecret = {
        token: result.tokens.access_token,
        refreshToken: result.tokens.refresh_token!,
        expiresAt: new Date(Date.now() + 30_000).toISOString(),
        oauthClientId: "client-123",
      };

      const refreshed = await refreshOAuthSecretIfNeeded({
        secret,
        tokenUrl: `http://127.0.0.1:${port}/token`,
        providerLabel: "MockSaaS",
      });
      expect(refreshed).toBe("acc-token-2");
      expect(secret.token).toBe("acc-token-2");
      expect(secret.refreshToken).toBe("ref-token-2");
      expect(refreshCount).toBe(1);
    } finally {
      await new Promise<void>((resolve) => oauthServer.close(() => resolve()));
    }
  });
});
