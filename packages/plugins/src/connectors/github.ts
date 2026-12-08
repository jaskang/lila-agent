import type {
  ConnectorDefinition,
  DecryptedSecret,
  NormalizedExternalEvent,
  ScopeDescriptor,
} from "@lila/protocol";
import { Octokit } from "@octokit/rest";
import { z } from "zod";
import { defineConnectorAction } from "./action-helper.js";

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

export const githubConnector: ConnectorDefinition = {
  id: "github",
  displayName: "GitHub",
  description:
    "轻量 Octokit 增量采集 Issue / PR / 变更与精简写动作；工程师 Bot 本机可用时优先使用 gh CLI。",
  authMode: "credentials",
  ingestMode: "poll",
  promptHint:
    "GitHub 仓库标识格式为 owner/repo；所有写操作（创建 Issue、评论、创建 PR）都会生成确认卡片供用户审核。",

  auth: {
    async startAuth(params, emit) {
      const token = typeof params.token === "string" ? params.token.trim() : "";
      const baseUrl =
        typeof params.baseUrl === "string" ? params.baseUrl.trim() : "";
      if (!token) {
        throw new Error("请输入 GitHub Personal Access Token");
      }

      emit({ type: "status", payload: { message: "正在校验 GitHub Token…" } });
      const secret: DecryptedSecret = baseUrl ? { token, baseUrl } : { token };
      const octokit = createOctokit(secret);
      const { data: user } = await octokit.users.getAuthenticated();
      return {
        displayName: user.login ? `GitHub · @${user.login}` : "GitHub",
        secret,
        meta: {
          login: user.login,
          avatarUrl: user.avatar_url,
          baseUrl: baseUrl || "https://api.github.com",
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
    const { data } = await octokit.repos.listForAuthenticatedUser({
      sort: "updated",
      per_page: 50,
    });
    return data.map((repo) => ({
      externalId: repo.full_name,
      name: repo.full_name,
      scopeType: "repo",
      meta: {
        private: repo.private,
        defaultBranch: repo.default_branch,
        htmlUrl: repo.html_url,
      },
    }));
  },

  ingest: {
    async poll({ secret, scopes }) {
      const octokit = createOctokit(secret);
      const events: NormalizedExternalEvent[] = [];
      const nextCursors: Record<string, string> = {};

      for (const scope of scopes) {
        const { owner, repo } = splitRepo(scope.externalId);
        const since =
          scope.syncCursor ??
          new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { data: items } = await octokit.issues.listForRepo({
          owner,
          repo,
          state: "all",
          sort: "updated",
          direction: "desc",
          since,
          per_page: 20,
        });

        let latestTimestamp = scope.syncCursor ?? new Date().toISOString();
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
            body: (item.body ?? "").slice(0, 1200) || `状态：${item.state}`,
            rawUrl: item.html_url,
            occurredAt: item.updated_at,
            meta: {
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
