import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  AuthAbortSignal,
  AuthProgressEvent,
  ConnectorDefinition,
  DecryptedSecret,
  NormalizedExternalEvent,
  ScopeDescriptor,
} from "@lila/protocol";
import { Octokit } from "@octokit/rest";
import { z } from "zod";
import { defineConnectorAction } from "./action-helper.js";

const execFileAsync = promisify(execFile);

async function readGhCliToken(baseUrl?: string): Promise<string> {
  const args = ["auth", "token"];
  if (baseUrl?.trim()) {
    try {
      const host = new URL(baseUrl).hostname;
      if (host && host !== "api.github.com" && host !== "github.com") {
        args.push("--hostname", host);
      }
    } catch {
      // Ignore malformed custom URL
    }
  }
  try {
    const { stdout } = await execFileAsync("gh", args, { timeout: 6000 });
    const token = stdout.trim();
    if (!token) {
      throw new Error("本机 gh CLI 未返回有效登录凭据，请先在终端执行 `gh auth login`。");
    }
    return token;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("ENOENT")) {
      throw new Error("本机未检测到 GitHub CLI（gh），请先安装或改用浏览器授权 / PAT。");
    }
    throw new Error(
      `无法从本机 gh CLI 读取登录态（请确认已执行 gh auth login）：${msg.slice(0, 180)}`,
    );
  }
}

async function runGitHubDeviceFlow(
  params: {
    clientId: string;
    scope: string;
    webBaseUrl: string;
  },
  emit: (event: AuthProgressEvent) => void,
  signal?: AuthAbortSignal,
): Promise<string> {
  const webBase = params.webBaseUrl.replace(/\/+$/, "");
  const codeResp = await fetch(`${webBase}/login/device/code`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: params.clientId,
      scope: params.scope,
    }).toString(),
  });

  if (!codeResp.ok) {
    const errText = await codeResp.text().catch(() => "");
    throw new Error(
      `GitHub Device Flow 初始化失败 (${codeResp.status})，请确认该 OAuth App 已开启 Device Flow：${errText.slice(0, 180)}`,
    );
  }

  const deviceData = (await codeResp.json()) as {
    device_code?: string;
    user_code?: string;
    verification_uri?: string;
    expires_in?: number;
    interval?: number;
    error?: string;
    error_description?: string;
  };

  if (!deviceData.device_code || !deviceData.user_code || !deviceData.verification_uri) {
    throw new Error(
      deviceData.error_description ||
        deviceData.error ||
        "GitHub 未返回有效的设备授权码",
    );
  }

  emit({
    type: "device_code",
    payload: {
      url: deviceData.verification_uri,
      userCode: deviceData.user_code,
      expiresIn: deviceData.expires_in ?? 900,
      message: "请在浏览器中输入下方 8 位授权码并点击同意授权…",
    },
  });

  let intervalSec = Math.max(5, Number(deviceData.interval ?? 5));
  const deadline = Date.now() + Math.min(deviceData.expires_in ?? 180, 180) * 1000;

  while (Date.now() < deadline) {
    if (signal?.aborted) {
      throw new Error("授权已取消");
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, intervalSec * 1000);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new Error("授权已取消"));
      };
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    const pollResp = await fetch(`${webBase}/login/oauth/access_token`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: params.clientId,
        device_code: deviceData.device_code,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      }).toString(),
    });

    if (!pollResp.ok) continue;
    const pollData = (await pollResp.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
      interval?: number;
    };

    if (pollData.access_token) {
      return pollData.access_token;
    }
    if (pollData.error === "authorization_pending") {
      continue;
    }
    if (pollData.error === "slow_down") {
      intervalSec = Math.max(intervalSec + 5, Number(pollData.interval ?? intervalSec + 5));
      continue;
    }
    if (pollData.error === "access_denied") {
      throw new Error("你已在浏览器中取消 GitHub 授权。");
    }
    if (pollData.error === "expired_token") {
      throw new Error("GitHub 设备授权码已过期，请重新发起授权。");
    }
    if (pollData.error) {
      throw new Error(
        `GitHub 授权失败：${pollData.error_description || pollData.error}`,
      );
    }
  }

  throw new Error("等待 GitHub 浏览器授权超时，请重试。");
}

function createOctokit(secret: DecryptedSecret): Octokit {
  const token = secret.token?.trim();
  if (!token) {
    throw new Error("GitHub 凭据缺少 Personal Access Token");
  }
  return new Octokit({
    auth: token,
    baseUrl: secret.baseUrl?.trim() || undefined,
  });
}

function splitRepo(fullName: string): { owner: string; repo: string } {
  const parts = fullName.trim().split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`仓库格式必须为 owner/repo，收到：${fullName}`);
  }
  return { owner: parts[0], repo: parts[1] };
}

function parseOwnerScope(
  externalId: string,
  scopeType?: string,
): { qualifier: "org" | "user"; owner: string } | null {
  const trimmed = externalId.trim();
  if (trimmed.startsWith("org:")) {
    const owner = trimmed.slice(4).trim();
    return owner ? { qualifier: "org", owner } : null;
  }
  if (trimmed.startsWith("user:")) {
    const owner = trimmed.slice(5).trim();
    return owner ? { qualifier: "user", owner } : null;
  }
  if ((scopeType === "org" || scopeType === "user") && !trimmed.includes("/")) {
    return trimmed ? { qualifier: scopeType, owner: trimmed } : null;
  }
  return null;
}

function extractRepoFromApiUrl(repositoryUrl?: string): string | null {
  if (!repositoryUrl) return null;
  const match = repositoryUrl.match(/\/repos\/([^/]+\/[^/]+?)(?:\/|$)/);
  return match?.[1] ?? null;
}

function formatSearchTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
  }
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export const githubConnector: ConnectorDefinition = {
  id: "github",
  displayName: "GitHub",
  description:
    "轻量 Octokit 增量采集 Issue / PR / 变更与精简写动作；工程师 Bot 本机可用时优先使用 gh CLI。",
  authMode: "credentials",
  ingestMode: "poll",
  promptHint:
    "GitHub 关注范围可以是整个组织（org:<org>）、账号（user:<login>）或具体仓库（owner/repo）。调用仓库动作时 repo 参数需为 owner/repo，如仅绑定了组织且不确定仓库名，可先调用 list_repos 查询；所有写操作（创建 Issue、评论、创建 PR）都会生成确认卡片供用户审核。",

  auth: {
    async startAuth(params, emit, signal) {
      const mode =
        typeof params.mode === "string" ? params.mode.trim() : "pat";
      const baseUrl =
        typeof params.baseUrl === "string" ? params.baseUrl.trim() : "";

      let token = "";
      let authSource: "gh_cli" | "device_flow" | "pat" = "pat";

      if (mode === "gh_cli") {
        authSource = "gh_cli";
        emit({
          type: "status",
          payload: { message: "正在读取本机 GitHub CLI（gh）登录态…" },
        });
        token = await readGhCliToken(baseUrl || undefined);
      } else if (mode === "device_flow") {
        authSource = "device_flow";
        const clientId =
          (typeof params.clientId === "string" ? params.clientId.trim() : "") ||
          process.env.LILA_GITHUB_CLIENT_ID?.trim() ||
          "";
        if (!clientId) {
          throw new Error(
            "请填写 GitHub OAuth App Client ID（或配置环境变量 LILA_GITHUB_CLIENT_ID，需在 GitHub App 设置中勾选 Enable Device Flow）。",
          );
        }
        const webBaseUrl =
          baseUrl && !baseUrl.includes("api.github.com")
            ? baseUrl.replace(/\/api\/v3\/?$/, "")
            : "https://github.com";
        token = await runGitHubDeviceFlow(
          { clientId, scope: "repo read:user", webBaseUrl },
          emit,
          signal,
        );
      } else {
        token = typeof params.token === "string" ? params.token.trim() : "";
        if (!token) {
          throw new Error("请输入 GitHub Personal Access Token");
        }
      }

      emit({ type: "status", payload: { message: "正在校验 GitHub 登录态…" } });
      const secret: DecryptedSecret = {
        token,
        ...(baseUrl ? { baseUrl } : {}),
        authSource,
      };
      const octokit = createOctokit(secret);
      const { data: user } = await octokit.users.getAuthenticated();
      return {
        displayName: user.login ? `GitHub · @${user.login}` : "GitHub",
        secret,
        meta: {
          login: user.login,
          avatarUrl: user.avatar_url,
          baseUrl: baseUrl || "https://api.github.com",
          authSource,
        },
      };
    },

    async testConnection(secret) {
      try {
        const octokit = createOctokit(secret);
        const { data: user } = await octokit.users.getAuthenticated();
        return {
          ok: true,
          displayName: user.login ? `GitHub · @${user.login}` : "GitHub",
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  },

  async listScopes(secret): Promise<ScopeDescriptor[]> {
    const octokit = createOctokit(secret);
    const [userRes, orgsRes, reposRes] = await Promise.all([
      octokit.users.getAuthenticated().catch(() => null),
      octokit.orgs.listForAuthenticatedUser({ per_page: 100 }).catch(() => ({ data: [] })),
      octokit.repos.listForAuthenticatedUser({
        sort: "updated",
        per_page: 100,
      }),
    ]);

    const authLogin = userRes?.data.login ?? null;
    const authLoginLower = authLogin?.toLowerCase() ?? null;
    const repos = reposRes.data;

    interface OwnerBucket {
      login: string;
      ownerType: "Organization" | "User";
      avatarUrl?: string;
      repoCount: number;
      latestOrder: number;
    }

    const ownerBuckets = new Map<string, OwnerBucket>();
    const upsertOwner = (
      login: string,
      ownerType: "Organization" | "User",
      avatarUrl?: string,
      order = Number.MAX_SAFE_INTEGER,
    ): OwnerBucket => {
      const key = login.toLowerCase();
      const existing = ownerBuckets.get(key);
      if (existing) {
        if (ownerType === "Organization") existing.ownerType = "Organization";
        if (!existing.avatarUrl && avatarUrl) existing.avatarUrl = avatarUrl;
        if (order < existing.latestOrder) existing.latestOrder = order;
        return existing;
      }
      const bucket: OwnerBucket = {
        login,
        ownerType,
        avatarUrl,
        repoCount: 0,
        latestOrder: order,
      };
      ownerBuckets.set(key, bucket);
      return bucket;
    };

    for (const org of orgsRes.data) {
      if (org.login) {
        upsertOwner(org.login, "Organization", org.avatar_url);
      }
    }

    if (authLogin) {
      upsertOwner(authLogin, "User", userRes?.data.avatar_url);
    }

    repos.forEach((repo, idx) => {
      const ownerLogin = repo.owner?.login;
      if (!ownerLogin) return;
      const ownerType =
        repo.owner?.type === "Organization" ? "Organization" : "User";
      const bucket = upsertOwner(ownerLogin, ownerType, repo.owner?.avatar_url, idx);
      bucket.repoCount += 1;
    });

    const sortedOwners = [...ownerBuckets.values()].sort((a, b) => {
      const rank = (bucket: OwnerBucket) => {
        if (bucket.ownerType === "Organization") return 0;
        if (authLoginLower && bucket.login.toLowerCase() === authLoginLower) return 1;
        return 2;
      };
      const rankDiff = rank(a) - rank(b);
      if (rankDiff !== 0) return rankDiff;
      if (a.latestOrder !== b.latestOrder) return a.latestOrder - b.latestOrder;
      return a.login.localeCompare(b.login);
    });

    const descriptors: ScopeDescriptor[] = [];

    for (const bucket of sortedOwners) {
      const isOrg = bucket.ownerType === "Organization";
      const isSelfUser =
        !isOrg && authLoginLower !== null && bucket.login.toLowerCase() === authLoginLower;
      if (!isOrg && !isSelfUser) continue;
      descriptors.push({
        externalId: isOrg ? `org:${bucket.login}` : `user:${bucket.login}`,
        name: bucket.login,
        scopeType: isOrg ? "org" : "user",
        meta: {
          owner: bucket.login,
          ownerType: bucket.ownerType,
          isSelfUser,
          repoCount: bucket.repoCount,
          avatarUrl: bucket.avatarUrl,
        },
      });
    }

    for (const repo of repos) {
      const ownerLogin = repo.owner?.login ?? repo.full_name.split("/")[0] ?? "";
      const bucket = ownerBuckets.get(ownerLogin.toLowerCase());
      const ownerType =
        bucket?.ownerType ??
        (repo.owner?.type === "Organization" ? "Organization" : "User");
      descriptors.push({
        externalId: repo.full_name,
        name: repo.full_name,
        scopeType: "repo",
        meta: {
          owner: ownerLogin,
          ownerType,
          repoName: repo.name,
          private: repo.private,
          defaultBranch: repo.default_branch,
          htmlUrl: repo.html_url,
          description: repo.description ?? undefined,
        },
      });
    }

    return descriptors;
  },

  ingest: {
    async poll({ secret, scopes }) {
      const octokit = createOctokit(secret);
      const events: NormalizedExternalEvent[] = [];
      const nextCursors: Record<string, string> = {};

      for (const scope of scopes) {
        const since =
          scope.syncCursor ??
          new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        let latestTimestamp = scope.syncCursor ?? new Date().toISOString();

        const ownerScope = parseOwnerScope(scope.externalId, scope.scopeType);
        if (ownerScope) {
          const sinceClean = formatSearchTimestamp(since);
          const { data } = await octokit.search.issuesAndPullRequests({
            q: `${ownerScope.qualifier}:${ownerScope.owner} updated:>=${sinceClean}`,
            sort: "updated",
            order: "desc",
            per_page: 30,
          });

          for (const item of data.items) {
            const isPr = Boolean(item.pull_request);
            if (item.updated_at > latestTimestamp) {
              latestTimestamp = item.updated_at;
            }
            const repoFullName =
              extractRepoFromApiUrl(item.repository_url) ?? ownerScope.owner;
            const shortRepo = repoFullName.includes("/")
              ? repoFullName.split("/")[1]
              : repoFullName;
            events.push({
              externalId: `github:${repoFullName}#${item.number}@${item.updated_at}`,
              scopeExternalId: scope.externalId,
              eventType: isPr ? "pr" : "issue",
              author: item.user?.login ?? "unknown",
              title: `[${shortRepo}] #${item.number} ${item.title}`,
              body: (item.body ?? "").slice(0, 4000) || `状态：${item.state}`,
              rawUrl: item.html_url,
              occurredAt: item.updated_at,
              meta: {
                repo: repoFullName,
                owner: ownerScope.owner,
                number: item.number,
                state: item.state,
                isPr,
              },
            });
          }

          nextCursors[scope.id] = latestTimestamp;
          continue;
        }

        const { owner, repo } = splitRepo(scope.externalId);
        const { data: items } = await octokit.issues.listForRepo({
          owner,
          repo,
          state: "all",
          sort: "updated",
          direction: "desc",
          since,
          per_page: 20,
        });

        for (const item of items) {
          const isPr = Boolean(item.pull_request);
          if (item.updated_at > latestTimestamp) {
            latestTimestamp = item.updated_at;
          }
          events.push({
            externalId: `github:${scope.externalId}#${item.number}@${item.updated_at}`,
            scopeExternalId: scope.externalId,
            eventType: isPr ? "pr" : "issue",
            author: item.user?.login ?? "unknown",
            title: `#${item.number} ${item.title}`,
            body: (item.body ?? "").slice(0, 4000) || `状态：${item.state}`,
            rawUrl: item.html_url,
            occurredAt: item.updated_at,
            meta: {
              repo: scope.externalId,
              number: item.number,
              state: item.state,
              isPr,
            },
          });
        }

        nextCursors[scope.id] = latestTimestamp;
      }

      return { events, nextCursors };
    },
  },

  actions: [
    defineConnectorAction({
      name: "list_repos",
      description: "列出指定 GitHub 组织或当前账号下近期活跃的仓库",
      riskLevel: "read",
      inputSchema: z.object({
        owner: z
          .string()
          .optional()
          .describe("可选，GitHub 组织名或用户名（如 ztor20），留空则返回当前账号可访问的近期仓库"),
        limit: z.number().int().min(1).max(50).optional().default(20),
      }),
      async execute(input, ctx) {
        const octokit = createOctokit(ctx.secret);
        const owner = input.owner?.trim();
        if (owner) {
          const ownerLower = owner.toLowerCase();
          let data: Array<{
            full_name: string;
            private: boolean;
            default_branch?: string;
            description: string | null;
            updated_at?: string | null;
            html_url: string;
          }>;
          try {
            const res = await octokit.repos.listForOrg({
              org: owner,
              sort: "updated",
              per_page: input.limit,
            });
            data = res.data;
          } catch {
            const authRes = await octokit.repos.listForAuthenticatedUser({
              sort: "updated",
              per_page: 100,
            });
            const matched = authRes.data
              .filter((r) => r.owner?.login?.toLowerCase() === ownerLower)
              .slice(0, input.limit);
            if (matched.length > 0) {
              data = matched;
            } else {
              const userRes = await octokit.repos.listForUser({
                username: owner,
                sort: "updated",
                per_page: input.limit,
              });
              data = userRes.data;
            }
          }
          return data.map((r) => ({
            fullName: r.full_name,
            private: r.private,
            defaultBranch: r.default_branch,
            description: r.description,
            updatedAt: r.updated_at,
            url: r.html_url,
          }));
        }
        const { data } = await octokit.repos.listForAuthenticatedUser({
          sort: "updated",
          per_page: input.limit,
        });
        return data.map((r) => ({
          fullName: r.full_name,
          private: r.private,
          defaultBranch: r.default_branch,
          description: r.description,
          updatedAt: r.updated_at,
          url: r.html_url,
        }));
      },
    }),

    defineConnectorAction({
      name: "list_issues",
      description: "列出绑定 GitHub 仓库的近期 Issue 或 PR",
      riskLevel: "read",
      inputSchema: z.object({
        repo: z.string().describe("owner/repo"),
        state: z.enum(["open", "closed", "all"]).optional().default("open"),
        limit: z.number().int().min(1).max(30).optional().default(10),
      }),
      async execute(input, ctx) {
        const octokit = createOctokit(ctx.secret);
        const { owner, repo } = splitRepo(input.repo);
        const { data } = await octokit.issues.listForRepo({
          owner,
          repo,
          state: input.state,
          per_page: input.limit,
        });
        return data.map((i) => ({
          number: i.number,
          title: i.title,
          state: i.state,
          isPr: Boolean(i.pull_request),
          author: i.user?.login,
          url: i.html_url,
          updatedAt: i.updated_at,
        }));
      },
    }),

    defineConnectorAction({
      name: "get_pr_diff",
      description: "查看指定 Pull Request 的变更文件与概览",
      riskLevel: "read",
      inputSchema: z.object({
        repo: z.string().describe("owner/repo"),
        pullNumber: z.number().int().min(1),
      }),
      async execute(input, ctx) {
        const octokit = createOctokit(ctx.secret);
        const { owner, repo } = splitRepo(input.repo);
        const [{ data: pr }, { data: files }] = await Promise.all([
          octokit.pulls.get({ owner, repo, pull_number: input.pullNumber }),
          octokit.pulls.listFiles({
            owner,
            repo,
            pull_number: input.pullNumber,
            per_page: 30,
          }),
        ]);
        return {
          number: pr.number,
          title: pr.title,
          state: pr.state,
          head: pr.head.ref,
          base: pr.base.ref,
          additions: pr.additions,
          deletions: pr.deletions,
          files: files.map((f) => ({
            filename: f.filename,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions,
            patch: f.patch?.slice(0, 1500),
          })),
        };
      },
    }),

    defineConnectorAction({
      name: "create_issue",
      description: "在指定 GitHub 仓库创建新 Issue",
      riskLevel: "write",
      inputSchema: z.object({
        repo: z.string().describe("owner/repo"),
        title: z.string().min(1),
        body: z.string().optional().default(""),
      }),
      async formatPreview(input) {
        return {
          summary: `在 GitHub 仓库 ${input.repo} 创建 Issue`,
          fields: [
            { label: "目标仓库", value: input.repo },
            { label: "标题", value: input.title, editable: true, fieldKey: "title" },
            { label: "正文", value: input.body, editable: true, fieldKey: "body" },
          ],
          warning: "将在远程 GitHub 仓库公开发布新 Issue。",
        };
      },
      async execute(input, ctx) {
        const octokit = createOctokit(ctx.secret);
        const { owner, repo } = splitRepo(input.repo);
        const { data } = await octokit.issues.create({
          owner,
          repo,
          title: input.title,
          body: input.body,
        });
        return { number: data.number, url: data.html_url };
      },
    }),

    defineConnectorAction({
      name: "comment_issue",
      description: "在指定 GitHub Issue 或 PR 下发表评论",
      riskLevel: "write",
      inputSchema: z.object({
        repo: z.string().describe("owner/repo"),
        issueNumber: z.number().int().min(1),
        body: z.string().min(1),
      }),
      async formatPreview(input) {
        return {
          summary: `评论 GitHub ${input.repo}#${input.issueNumber}`,
          fields: [
            { label: "目标", value: `${input.repo}#${input.issueNumber}` },
            { label: "评论内容", value: input.body, editable: true, fieldKey: "body" },
          ],
          warning: "评论将直接发布到 GitHub Issue / PR。",
        };
      },
      async execute(input, ctx) {
        const octokit = createOctokit(ctx.secret);
        const { owner, repo } = splitRepo(input.repo);
        const { data } = await octokit.issues.createComment({
          owner,
          repo,
          issue_number: input.issueNumber,
          body: input.body,
        });
        return { id: data.id, url: data.html_url };
      },
    }),

    defineConnectorAction({
      name: "create_pr",
      description: "在指定 GitHub 仓库创建 Pull Request",
      riskLevel: "write",
      inputSchema: z.object({
        repo: z.string().describe("owner/repo"),
        title: z.string().min(1),
        head: z.string().min(1),
        base: z.string().min(1).default("main"),
        body: z.string().optional().default(""),
      }),
      async formatPreview(input) {
        return {
          summary: `创建 GitHub PR（${input.head} → ${input.base}）`,
          fields: [
            { label: "仓库", value: input.repo },
            { label: "分支", value: `${input.head} → ${input.base}` },
            { label: "PR 标题", value: input.title, editable: true, fieldKey: "title" },
            { label: "PR 说明", value: input.body, editable: true, fieldKey: "body" },
          ],
          warning: "将在远程 GitHub 仓库创建 Pull Request。",
        };
      },
      async execute(input, ctx) {
        const octokit = createOctokit(ctx.secret);
        const { owner, repo } = splitRepo(input.repo);
        const { data } = await octokit.pulls.create({
          owner,
          repo,
          title: input.title,
          head: input.head,
          base: input.base,
          body: input.body,
        });
        return { number: data.number, url: data.html_url };
      },
    }),
  ],
};
