import type {
  ConnectorDefinition,
  DecryptedSecret,
  NormalizedExternalEvent,
  ScopeDescriptor,
} from "@lila/protocol";
import { z } from "zod";
import { defineConnectorAction } from "./action-helper.js";

const ASANA_BASE_URL = "https://app.asana.com/api/1.0";

async function asanaFetch<T>(
  secret: DecryptedSecret,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const token = secret.token?.trim();
  if (!token) {
    throw new Error("Asana 凭据缺少 Personal Access Token");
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
  assignee?: { name?: string } | null;
}

export const asanaConnector: ConnectorDefinition = {
  id: "asana",
  displayName: "Asana",
  description:
    "按 Workspace / Project 增量同步任务变更与截止日期，经用户确认后可更新状态或评论。",
  authMode: "credentials",
  ingestMode: "poll",
  promptHint:
    "Asana 项目按 Project GID 绑定到空间；创建任务、更新任务或发表评论均需经待拍板卡片确认。",

  auth: {
    async startAuth(params, emit) {
      const token = typeof params.token === "string" ? params.token.trim() : "";
      if (!token) {
        throw new Error("请输入 Asana Personal Access Token");
      }
      emit({ type: "status", payload: { message: "正在验证 Asana PAT…" } });
      const secret: DecryptedSecret = { token };
      const me = await asanaFetch<AsanaUser>(secret, "/users/me");
      return {
        displayName: me.name ? `Asana · ${me.name}` : "Asana",
        secret,
        meta: {
          userGid: me.gid,
          email: me.email,
          workspaces: me.workspaces ?? [],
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
        const modifiedSince =
          scope.syncCursor ??
          new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
        const fields = "gid,name,completed,due_on,modified_at,notes,permalink_url,assignee.name";
        const tasks = await asanaFetch<AsanaTask[]>(
          secret,
          `/projects/${encodeURIComponent(scope.externalId)}/tasks?opt_fields=${encodeURIComponent(fields)}&modified_since=${encodeURIComponent(modifiedSince)}&limit=30`,
        );

        let latestTimestamp = scope.syncCursor ?? new Date().toISOString();
        for (const task of tasks) {
          const occurredAt = task.modified_at ?? new Date().toISOString();
          if (occurredAt > latestTimestamp) {
            latestTimestamp = occurredAt;
          }
          const metaParts = [
            task.completed ? "已完成" : "进行中",
            task.due_on ? `截止 ${task.due_on}` : null,
            task.assignee?.name ? `负责人 ${task.assignee.name}` : null,
          ].filter(Boolean);

          events.push({
            externalId: `asana:${task.gid}@${occurredAt}`,
            scopeExternalId: scope.externalId,
            eventType: "task_updated",
            author: task.assignee?.name ?? "Asana",
            title: task.name,
            body: [metaParts.join(" · "), task.notes?.slice(0, 800)]
              .filter(Boolean)
              .join("\n"),
            rawUrl: task.permalink_url,
            occurredAt,
            meta: {
              taskGid: task.gid,
              completed: Boolean(task.completed),
              dueOn: task.due_on ?? null,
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
      name: "list_tasks",
      description: "查询绑定 Asana 项目中的任务列表",
      riskLevel: "read",
      inputSchema: z.object({
        projectGid: z.string().min(1),
        limit: z.number().int().min(1).max(50).optional().default(20),
      }),
      async execute(input, ctx) {
        const fields = "gid,name,completed,due_on,assignee.name,permalink_url";
        return asanaFetch<AsanaTask[]>(
          ctx.secret,
          `/projects/${encodeURIComponent(input.projectGid)}/tasks?opt_fields=${encodeURIComponent(fields)}&limit=${input.limit}`,
        );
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
          `/tasks/${encodeURIComponent(input.taskGid)}`,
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
