import type {
  ConnectorDefinition,
  DecryptedSecret,
  NormalizedExternalEvent,
  ScopeDescriptor,
} from "@lila/protocol";
import { z } from "zod";
import {
  refreshOAuthSecretIfNeeded,
  runOAuthPkceFlow,
} from "../auth/oauth-helper.js";
import { defineConnectorAction } from "./action-helper.js";

const ASANA_BASE_URL = "https://app.asana.com/api/1.0";
const ASANA_AUTHORIZE_URL = "https://app.asana.com/-/oauth_authorize";
const ASANA_TOKEN_URL = "https://app.asana.com/-/oauth_token";

async function asanaFetch<T>(
  secret: DecryptedSecret,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const token = await refreshOAuthSecretIfNeeded({
    secret,
    tokenUrl: ASANA_TOKEN_URL,
    providerLabel: "Asana",
  });
  if (!token) {
    throw new Error("Asana 凭据缺少访问令牌，请重新授权连接");
  }
  const response = await fetch(`${ASANA_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Asana API ${response.status}: ${errText.slice(0, 240)}`);
  }
  const payload = (await response.json()) as { data: T };
  return payload.data;
}

interface AsanaUser {
  gid: string;
  name: string;
  email?: string;
  workspaces?: Array<{ gid: string; name: string }>;
}

interface AsanaProject {
  gid: string;
  name: string;
  workspace?: { gid: string; name: string };
}

interface AsanaTask {
  gid: string;
  name: string;
  completed?: boolean;
  due_on?: string | null;
  modified_at?: string;
  notes?: string;
  permalink_url?: string;
  assignee?: { gid?: string; name?: string } | null;
  projects?: Array<{ gid: string; name: string }>;
}

const TASK_OPT_FIELDS =
  "gid,name,completed,due_on,modified_at,notes,permalink_url,assignee.name,projects.gid,projects.name";

function formatTaskSummary(t: AsanaTask) {
  return {
    gid: t.gid,
    name: t.name,
    completed: Boolean(t.completed),
    dueOn: t.due_on ?? null,
    assignee: t.assignee?.name ?? null,
    projects: (t.projects ?? []).map((p) => p.name),
    notes: t.notes ? t.notes.slice(0, 300) : "",
    url: t.permalink_url ?? null,
    modifiedAt: t.modified_at ?? null,
  };
}

export const asanaConnector: ConnectorDefinition = {
  id: "asana",
  displayName: "Asana",
  description:
    "按 Workspace / Project 增量同步任务变更与截止日期，支持查询指派给我的单子及经确认后更新任务。",
  authMode: "credentials",
  ingestMode: "poll",
  promptHint:
    "查询指派给用户的单子请优先调用 asana:list_my_tasks；查看项目单子用 asana:list_tasks；搜索单子用 asana:search_tasks；写操作需经待拍板卡片确认。",

  auth: {
    async startAuth(params, emit, signal) {
      const mode =
        typeof params.mode === "string" ? params.mode.trim() : "pat";
      let secret: DecryptedSecret;
      let authSource: "oauth_pkce" | "pat" = "pat";

      if (mode === "oauth_pkce") {
        authSource = "oauth_pkce";
        const clientId =
          (typeof params.clientId === "string" ? params.clientId.trim() : "") ||
          process.env.LILA_ASANA_CLIENT_ID?.trim() ||
          "";
        const clientSecret =
          (typeof params.clientSecret === "string"
            ? params.clientSecret.trim()
            : "") ||
          process.env.LILA_ASANA_CLIENT_SECRET?.trim() ||
          "";

        if (!clientId) {
          throw new Error(
            "请填写 Asana OAuth App 的 Client ID（在 Asana 开发者控制台勾选「原生或命令行应用程序」即可免填 Client Secret）。",
          );
        }

        const customCallback =
          typeof params.redirectUri === "string" ? params.redirectUri.trim() : "";
        let redirectHost: "localhost" | "127.0.0.1" = "localhost";
        let preferredPort = 3334;
        let callbackPath = "/oauth/callback";
        if (customCallback) {
          try {
            const parsed = new URL(customCallback);
            if (parsed.hostname === "127.0.0.1") redirectHost = "127.0.0.1";
            if (parsed.port) preferredPort = Number(parsed.port);
            if (parsed.pathname) callbackPath = parsed.pathname;
          } catch {
            // Keep default localhost:3334/oauth/callback
          }
        }

        const { tokens, expiresAt } = await runOAuthPkceFlow(
          {
            providerLabel: "Asana",
            authorizeUrl: ASANA_AUTHORIZE_URL,
            tokenUrl: ASANA_TOKEN_URL,
            clientId,
            clientSecret: clientSecret || undefined,
            redirectHost,
            preferredPort,
            callbackPath,
          },
          emit,
          signal,
        );

        secret = {
          token: tokens.access_token,
          ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
          ...(expiresAt ? { expiresAt } : {}),
          oauthClientId: clientId,
          ...(clientSecret ? { oauthClientSecret: clientSecret } : {}),
          authSource,
        };
      } else {
        const token = typeof params.token === "string" ? params.token.trim() : "";
        if (!token) {
          throw new Error("请输入 Asana Personal Access Token");
        }
        emit({ type: "status", payload: { message: "正在验证 Asana PAT…" } });
        secret = { token, authSource: "pat" };
      }

      emit({ type: "status", payload: { message: "正在获取 Asana 账号信息…" } });
      const me = await asanaFetch<AsanaUser>(secret, "/users/me");
      return {
        displayName: me.name ? `Asana · ${me.name}` : "Asana",
        secret,
        meta: {
          userGid: me.gid,
          email: me.email,
          workspaces: me.workspaces ?? [],
          authSource,
        },
      };
    },

    async testConnection(secret) {
      try {
        const me = await asanaFetch<AsanaUser>(secret, "/users/me");
        return {
          ok: true,
          displayName: me.name ? `Asana · ${me.name}` : "Asana",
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
    const me = await asanaFetch<AsanaUser>(secret, "/users/me");
    const workspaces = me.workspaces ?? [];
    const descriptors: ScopeDescriptor[] = [];

    for (const ws of workspaces) {
      const projects = await asanaFetch<AsanaProject[]>(
        secret,
        `/workspaces/${encodeURIComponent(ws.gid)}/projects?archived=false&limit=50`,
      );
      for (const proj of projects) {
        descriptors.push({
          externalId: proj.gid,
          name: `${ws.name} / ${proj.name}`,
          scopeType: "project",
          meta: { workspaceGid: ws.gid, workspaceName: ws.name },
        });
      }
    }
    return descriptors;
  },

  ingest: {
    async poll({ secret, scopes }) {
      const events: NormalizedExternalEvent[] = [];
      const nextCursors: Record<string, string> = {};

      for (const scope of scopes) {
        // Fetch active (incomplete) tasks in the project; /projects/{gid}/tasks supports completed_since=now reliably
        const tasks = await asanaFetch<AsanaTask[]>(
          secret,
          `/projects/${encodeURIComponent(scope.externalId)}/tasks?completed_since=now&opt_fields=${encodeURIComponent(TASK_OPT_FIELDS)}&limit=50`,
        );

        let latestTimestamp = scope.syncCursor ?? "";
        for (const task of tasks) {
          const occurredAt = task.modified_at ?? new Date().toISOString();
          if (scope.syncCursor && occurredAt <= scope.syncCursor) {
            continue;
          }
          if (occurredAt > latestTimestamp) {
            latestTimestamp = occurredAt;
          }
          const metaParts = [
            task.completed ? "已完成" : "进行中",
            task.due_on ? `截止 ${task.due_on}` : null,
            task.assignee?.name ? `负责人 ${task.assignee.name}` : "未指派",
          ].filter(Boolean);

          events.push({
            externalId: `asana:${task.gid}@${occurredAt}`,
            scopeExternalId: scope.externalId,
            eventType: "task_updated",
            author: task.assignee?.name ?? "Asana",
            title: task.name,
            body: [metaParts.join(" · "), task.notes?.slice(0, 600)]
              .filter(Boolean)
              .join("\n"),
            rawUrl: task.permalink_url,
            occurredAt,
            meta: {
              taskGid: task.gid,
              completed: Boolean(task.completed),
              dueOn: task.due_on ?? null,
              projectName: scope.name,
            },
          });
        }
        nextCursors[scope.id] = latestTimestamp || new Date().toISOString();
      }

      return { events, nextCursors };
    },
  },

  actions: [
    defineConnectorAction({
      name: "list_my_tasks",
      description:
        "查询当前 Asana 账号指派给“我”的所有未完成任务（可选择是否仅限定在当前空间绑定的项目内）",
      riskLevel: "read",
      inputSchema: z.object({
        includeCompleted: z.boolean().optional().default(false),
        onlyBoundProjects: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(100).optional().default(50),
      }),
      async execute(input, ctx) {
        const me = await asanaFetch<AsanaUser>(ctx.secret, "/users/me");
        const workspaces = me.workspaces ?? [];
        const boundProjectGids = new Set(ctx.boundScopes.map((s) => s.externalId));
        const allTasks: AsanaTask[] = [];

        for (const ws of workspaces) {
          const completedParam = input.includeCompleted
            ? ""
            : "&completed_since=now";
          const tasks = await asanaFetch<AsanaTask[]>(
            ctx.secret,
            `/tasks?assignee=me&workspace=${encodeURIComponent(ws.gid)}${completedParam}&opt_fields=${encodeURIComponent(TASK_OPT_FIELDS)}&limit=${input.limit}`,
          );
          allTasks.push(...tasks);
        }

        const filtered = input.onlyBoundProjects
          ? allTasks.filter((t) =>
              (t.projects ?? []).some((p) => boundProjectGids.has(p.gid)),
            )
          : allTasks;

        return {
          user: me.name,
          total: filtered.length,
          tasks: filtered.slice(0, input.limit).map(formatTaskSummary),
        };
      },
    }),

    defineConnectorAction({
      name: "list_tasks",
      description:
        "列出指定 Asana 项目（或省略 projectGid 时列出当前空间已绑定全部项目）中的未完成任务",
      riskLevel: "read",
      inputSchema: z.object({
        projectGid: z.string().optional(),
        includeCompleted: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(50).optional().default(25),
      }),
      async execute(input, ctx) {
        const targetScopes = input.projectGid
          ? ctx.boundScopes.filter((s) => s.externalId === input.projectGid)
          : ctx.boundScopes;

        const completedParam = input.includeCompleted
          ? ""
          : "&completed_since=now";

        const results: Array<{
          projectGid: string;
          projectName: string;
          tasks: ReturnType<typeof formatTaskSummary>[];
        }> = [];

        const perProjectLimit =
          targetScopes.length > 1
            ? Math.max(8, Math.floor(input.limit / targetScopes.length))
            : input.limit;

        for (const sc of targetScopes) {
          const tasks = await asanaFetch<AsanaTask[]>(
            ctx.secret,
            `/projects/${encodeURIComponent(sc.externalId)}/tasks?opt_fields=${encodeURIComponent(TASK_OPT_FIELDS)}${completedParam}&limit=${perProjectLimit}`,
          );
          results.push({
            projectGid: sc.externalId,
            projectName: sc.name,
            tasks: tasks.map(formatTaskSummary),
          });
        }

        return results;
      },
    }),

    defineConnectorAction({
      name: "search_tasks",
      description: "按关键词或负责人名称在当前空间绑定的 Asana 项目任务中筛选查找",
      riskLevel: "read",
      inputSchema: z.object({
        query: z.string().min(1),
        includeCompleted: z.boolean().optional().default(false),
        limit: z.number().int().min(1).max(40).optional().default(20),
      }),
      async execute(input, ctx) {
        const needle = input.query.trim().toLowerCase();
        const completedParam = input.includeCompleted
          ? ""
          : "&completed_since=now";
        const matched: ReturnType<typeof formatTaskSummary>[] = [];

        for (const sc of ctx.boundScopes) {
          const tasks = await asanaFetch<AsanaTask[]>(
            ctx.secret,
            `/projects/${encodeURIComponent(sc.externalId)}/tasks?opt_fields=${encodeURIComponent(TASK_OPT_FIELDS)}${completedParam}&limit=50`,
          );
          for (const t of tasks) {
            const haystack = `${t.name} ${t.notes ?? ""} ${t.assignee?.name ?? ""}`.toLowerCase();
            if (haystack.includes(needle)) {
              matched.push(formatTaskSummary(t));
              if (matched.length >= input.limit) break;
            }
          }
          if (matched.length >= input.limit) break;
        }

        return { total: matched.length, tasks: matched };
      },
    }),

    defineConnectorAction({
      name: "get_task",
      description: "查看单条 Asana 任务的完整详情",
      riskLevel: "read",
      inputSchema: z.object({
        taskGid: z.string().min(1),
      }),
      async execute(input, ctx) {
        return asanaFetch<AsanaTask>(
          ctx.secret,
          `/tasks/${encodeURIComponent(input.taskGid)}?opt_fields=${encodeURIComponent(TASK_OPT_FIELDS)}`,
        );
      },
    }),

    defineConnectorAction({
      name: "create_task",
      description: "在指定 Asana 项目中创建新任务",
      riskLevel: "write",
      inputSchema: z.object({
        projectGid: z.string().min(1),
        name: z.string().min(1),
        notes: z.string().optional().default(""),
        dueOn: z.string().optional(),
      }),
      async formatPreview(input) {
        return {
          summary: `在 Asana 创建任务「${input.name}」`,
          fields: [
            { label: "项目 GID", value: input.projectGid },
            { label: "任务标题", value: input.name, editable: true, fieldKey: "name" },
            { label: "说明", value: input.notes, editable: true, fieldKey: "notes" },
            ...(input.dueOn ? [{ label: "截止日期", value: input.dueOn }] : []),
          ],
          warning: "将在 Asana 项目中写入新任务。",
        };
      },
      async execute(input, ctx) {
        return asanaFetch<AsanaTask>(ctx.secret, "/tasks", {
          method: "POST",
          body: JSON.stringify({
            data: {
              name: input.name,
              notes: input.notes,
              projects: [input.projectGid],
              ...(input.dueOn ? { due_on: input.dueOn } : {}),
            },
          }),
        });
      },
    }),

    defineConnectorAction({
      name: "update_task",
      description: "更新指定 Asana 任务的状态、标题、备注或截止日期",
      riskLevel: "write",
      inputSchema: z.object({
        taskGid: z.string().min(1),
        name: z.string().optional(),
        completed: z.boolean().optional(),
        notes: z.string().optional(),
        dueOn: z.string().optional(),
      }),
      async formatPreview(input) {
        const changes: string[] = [];
        if (input.completed !== undefined) {
          changes.push(`状态 → ${input.completed ? "已完成" : "未完成"}`);
        }
        if (input.dueOn) changes.push(`截止 → ${input.dueOn}`);
        if (input.name) changes.push(`标题 → ${input.name}`);
        return {
          summary: `更新 Asana 任务 ${input.taskGid}（${changes.join("，") || "更新备注"}）`,
          fields: [
            { label: "任务 GID", value: input.taskGid },
            ...(input.name ? [{ label: "标题", value: input.name, editable: true, fieldKey: "name" }] : []),
            ...(input.notes !== undefined
              ? [{ label: "备注", value: input.notes, editable: true, fieldKey: "notes" }]
              : []),
          ],
          warning: "将修改远程 Asana 任务数据。",
        };
      },
      async execute(input, ctx) {
        return asanaFetch<AsanaTask>(
          ctx.secret,
          `/tasks/${encodeURIComponent(input.taskGid)}`,
          {
            method: "PUT",
            body: JSON.stringify({
              data: {
                ...(input.name !== undefined ? { name: input.name } : {}),
                ...(input.completed !== undefined ? { completed: input.completed } : {}),
                ...(input.notes !== undefined ? { notes: input.notes } : {}),
                ...(input.dueOn !== undefined ? { due_on: input.dueOn } : {}),
              },
            }),
          },
        );
      },
    }),

    defineConnectorAction({
      name: "add_comment",
      description: "在指定 Asana 任务下发表评论",
      riskLevel: "write",
      inputSchema: z.object({
        taskGid: z.string().min(1),
        text: z.string().min(1),
      }),
      async formatPreview(input) {
        return {
          summary: `评论 Asana 任务 ${input.taskGid}`,
          fields: [
            { label: "任务 GID", value: input.taskGid },
            { label: "评论内容", value: input.text, editable: true, fieldKey: "text" },
          ],
          warning: "评论将对 Asana 项目成员可见。",
        };
      },
      async execute(input, ctx) {
        return asanaFetch(
          ctx.secret,
          `/tasks/${encodeURIComponent(input.taskGid)}/stories`,
          {
            method: "POST",
            body: JSON.stringify({ data: { text: input.text } }),
          },
        );
      },
    }),
  ],
};
