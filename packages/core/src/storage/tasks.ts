import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  PendingExecutionResult,
  PendingItem,
  PendingKind,
  PendingStatus,
  Task,
  TaskStatus,
  TaskStep,
  TaskStepType,
} from "@lila/protocol";

interface TaskRow {
  id: string;
  space_id: string;
  topic_id: string | null;
  bot_id: string;
  title: string;
  brief_json: string;
  external_session_id: string | null;
  status: TaskStatus;
  progress_text: string | null;
  result_summary: string | null;
  error_text: string | null;
  created_at: string;
  finished_at: string | null;
}

interface TaskStepRow {
  id: string;
  task_id: string;
  seq: number;
  step_type: TaskStepType;
  payload_json: string;
  created_at: string;
}

export interface PendingRow {
  id: string;
  space_id: string;
  topic_id: string | null;
  task_id: string | null;
  bot_id: string;
  kind: PendingKind;
  title: string;
  preview_json: string;
  status: PendingStatus;
  user_response_json: string | null;
  execution_result_json: string | null;
  created_at: string;
}

export interface StoredTaskBrief {
  objective: string;
  contextSummary: string;
  workspaceDir?: string;
  additionalDirs?: string[];
  isScratchWorkspace?: boolean;
  allowGhCli?: boolean;
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapTaskRow(row: TaskRow): Task {
  return {
    id: row.id,
    spaceId: row.space_id,
    topicId: row.topic_id,
    botId: row.bot_id,
    title: row.title,
    externalSessionId: row.external_session_id,
    status: row.status,
    progressText: row.progress_text,
    resultSummary: row.result_summary,
    errorText: row.error_text,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

function mapStepRow(row: TaskStepRow): TaskStep {
  return {
    id: row.id,
    taskId: row.task_id,
    seq: row.seq,
    stepType: row.step_type,
    payload: safeParseJson<Record<string, unknown>>(row.payload_json, {}),
    createdAt: row.created_at,
  };
}

export function parsePendingExecutionResult(
  raw: string | null | undefined,
): PendingExecutionResult | null {
  const parsed = safeParseJson<Record<string, unknown> | null>(raw ?? null, null);
  if (!parsed || typeof parsed !== "object") return null;
  const rawStatus = parsed.status;
  const status =
    rawStatus === "executing" || rawStatus === "succeeded" || rawStatus === "failed"
      ? rawStatus
      : parsed.ok === false
        ? "failed"
        : parsed.ok === true
          ? "succeeded"
          : null;
  if (!status) return null;
  return {
    status,
    ...(typeof parsed.ok === "boolean" ? { ok: parsed.ok } : {}),
    ...("output" in parsed ? { output: parsed.output } : {}),
    ...(typeof parsed.error === "string" ? { error: parsed.error } : {}),
    ...(typeof parsed.updatedAt === "string" ? { updatedAt: parsed.updatedAt } : {}),
  };
}

export function mapPendingRow(row: PendingRow): PendingItem {
  const preview = safeParseJson<Record<string, unknown>>(row.preview_json, {});
  // A reopened receipt must show the approved text, including edits made before submission.
  if (row.status === "edited_approved" || row.status === "approved") {
    const response = safeParseJson<Record<string, unknown>>(row.user_response_json, {});
    if (typeof response.draft === "string") preview.draft = response.draft;
    if (typeof response.prTitle === "string") preview.prTitle = response.prTitle;
    const edits = response.edits as Record<string, unknown> | undefined;
    if (Array.isArray(preview.fields)) {
      for (const field of preview.fields) {
        if (!field?.editable || !field.fieldKey) continue;
        const value = edits?.[field.fieldKey] ??
          (field.fieldKey === preview.editableFieldKey ? response.draft : undefined);
        if (typeof value === "string") field.value = value;
      }
    }
  }
  return {
    id: row.id,
    spaceId: row.space_id,
    topicId: row.topic_id,
    taskId: row.task_id,
    botId: row.bot_id,
    kind: row.kind,
    title: row.title,
    preview,
    status: row.status,
    executionResult: parsePendingExecutionResult(row.execution_result_json),
    createdAt: row.created_at,
  };
}

export class TaskRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  createTask(input: {
    spaceId: string;
    topicId?: string | null;
    botId: string;
    title: string;
    brief: StoredTaskBrief;
  }): Task {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO tasks (id, space_id, topic_id, bot_id, title, brief_json, status, progress_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'queued', '排队等待执行', ?)`,
      )
      .run(
        id,
        input.spaceId,
        input.topicId ?? null,
        input.botId,
        input.title.trim(),
        JSON.stringify(input.brief),
        now,
      );

    return this.getTask(id)!;
  }

  getTask(taskId: string): Task | null {
    const row = this.db
      .prepare(
        `SELECT id, space_id, topic_id, bot_id, title, brief_json, external_session_id, status, progress_text, result_summary, error_text, created_at, finished_at
         FROM tasks
         WHERE id = ?`,
      )
      .get(taskId) as unknown as TaskRow | undefined;
    return row ? mapTaskRow(row) : null;
  }

  getTaskBrief(taskId: string): StoredTaskBrief | null {
    const row = this.db
      .prepare("SELECT brief_json FROM tasks WHERE id = ?")
      .get(taskId) as unknown as { brief_json: string } | undefined;
    if (!row) return null;
    return safeParseJson<StoredTaskBrief | null>(row.brief_json, null);
  }

  updateTask(
    taskId: string,
    patch: {
      status?: TaskStatus;
      progressText?: string | null;
      resultSummary?: string | null;
      errorText?: string | null;
      externalSessionId?: string | null;
      finishedAt?: string | null;
    },
  ): Task | null {
    const current = this.getTask(taskId);
    if (!current) return null;

    const nextStatus = patch.status ?? current.status;
    const nextProgress =
      patch.progressText !== undefined ? patch.progressText : current.progressText;
    const nextResult =
      patch.resultSummary !== undefined ? patch.resultSummary : current.resultSummary;
    const nextError =
      patch.errorText !== undefined ? patch.errorText : current.errorText;
    const nextExternalSession =
      patch.externalSessionId !== undefined
        ? patch.externalSessionId
        : current.externalSessionId;
    const nextFinished =
      patch.finishedAt !== undefined ? patch.finishedAt : current.finishedAt;

    this.db
      .prepare(
        `UPDATE tasks
         SET status = ?, progress_text = ?, result_summary = ?, error_text = ?, external_session_id = ?, finished_at = ?
         WHERE id = ?`,
      )
      .run(
        nextStatus,
        nextProgress,
        nextResult,
        nextError,
        nextExternalSession,
        nextFinished,
        taskId,
      );

    return this.getTask(taskId);
  }

  markIncompleteTasksInterrupted(): Task[] {
    const rows = this.db
      .prepare(
        `SELECT id
         FROM tasks
         WHERE status IN ('queued', 'running', 'waiting_user')`,
      )
      .all() as unknown as Array<{ id: string }>;

    if (rows.length === 0) return [];

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `UPDATE tasks
           SET status = 'interrupted', progress_text = '应用重启中断，可点击继续执行'
           WHERE status IN ('queued', 'running', 'waiting_user')`,
        )
        .run();
      this.db
        .prepare(
          `UPDATE pending_items
           SET status = 'expired'
           WHERE status = 'pending' AND task_id IN (SELECT id FROM tasks WHERE status = 'interrupted')`,
        )
        .run();
      this.db
        .prepare("UPDATE bots SET status = 'idle' WHERE status = 'busy'")
        .run();
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    return rows
      .map((r) => this.getTask(r.id))
      .filter((t): t is Task => Boolean(t));
  }

  appendStep(
    taskId: string,
    stepType: TaskStepType,
    payload: Record<string, unknown>,
  ): TaskStep {
    const id = randomUUID();
    const now = new Date().toISOString();
    const seqRow = this.db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM task_steps WHERE task_id = ?")
      .get(taskId) as unknown as { max_seq: number };
    const seq = seqRow.max_seq + 1;

    this.db
      .prepare(
        `INSERT INTO task_steps (id, task_id, seq, step_type, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, taskId, seq, stepType, JSON.stringify(payload), now);

    return {
      id,
      taskId,
      seq,
      stepType,
      payload,
      createdAt: now,
    };
  }

  listSteps(taskId: string): TaskStep[] {
    const rows = this.db
      .prepare(
        `SELECT id, task_id, seq, step_type, payload_json, created_at
         FROM task_steps
         WHERE task_id = ?
         ORDER BY seq ASC`,
      )
      .all(taskId) as unknown as TaskStepRow[];
    return rows.map(mapStepRow);
  }

  createPendingItem(input: {
    spaceId: string;
    topicId?: string | null;
    taskId?: string | null;
    botId: string;
    kind: PendingKind;
    title: string;
    preview: Record<string, unknown>;
    actionPayload?: Record<string, unknown> | null;
  }): PendingItem {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO pending_items (id, space_id, topic_id, task_id, bot_id, kind, title, preview_json, action_payload_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .run(
        id,
        input.spaceId,
        input.topicId ?? null,
        input.taskId ?? null,
        input.botId,
        input.kind,
        input.title,
        JSON.stringify(input.preview),
        input.actionPayload ? JSON.stringify(input.actionPayload) : null,
        now,
      );

    return this.getPendingItem(id)!;
  }

  getPendingItem(pendingId: string): PendingItem | null {
    const row = this.db
      .prepare(
        `SELECT id, space_id, topic_id, task_id, bot_id, kind, title, preview_json, action_payload_json, status, user_response_json, executed_at, execution_result_json, created_at
         FROM pending_items
         WHERE id = ?`,
      )
      .get(pendingId) as unknown as PendingRow | undefined;
    return row ? mapPendingRow(row) : null;
  }

  getPendingActionPayload(pendingId: string): Record<string, unknown> | null {
    const row = this.db
      .prepare("SELECT action_payload_json FROM pending_items WHERE id = ?")
      .get(pendingId) as unknown as { action_payload_json: string | null } | undefined;
    if (!row?.action_payload_json) return null;
    return safeParseJson<Record<string, unknown> | null>(
      row.action_payload_json,
      null,
    );
  }

  savePendingExecutionResult(
    pendingId: string,
    result: Record<string, unknown>,
  ): void {
    this.db
      .prepare(
        `UPDATE pending_items
         SET execution_result_json = ?
         WHERE id = ?`,
      )
      .run(JSON.stringify(result), pendingId);
  }

  listPendingByTask(taskId: string): PendingItem[] {
    const rows = this.db
      .prepare(
        `SELECT id, space_id, topic_id, task_id, bot_id, kind, title, preview_json, action_payload_json, status, user_response_json, executed_at, execution_result_json, created_at
         FROM pending_items
         WHERE task_id = ?
         ORDER BY created_at DESC`,
      )
      .all(taskId) as unknown as PendingRow[];
    return rows.map(mapPendingRow);
  }

  resolvePendingAtomic(
    pendingId: string,
    decision: "approved" | "edited_approved" | "rejected" | "answered",
    response?: Record<string, unknown>,
  ): { resolved: boolean; item: PendingItem | null } {
    const mappedStatus: PendingStatus =
      decision === "answered" ? "approved" : decision;

    this.db.exec("BEGIN");
    try {
      const res = this.db
        .prepare(
          `UPDATE pending_items
           SET status = ?, user_response_json = ?, executed_at = ?
           WHERE id = ? AND status = 'pending' AND executed_at IS NULL`,
        )
        .run(
          mappedStatus,
          response ? JSON.stringify(response) : null,
          new Date().toISOString(),
          pendingId,
        );
      this.db.exec("COMMIT");

      const item = this.getPendingItem(pendingId);
      return {
        resolved: Number(res.changes) === 1,
        item,
      };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
}
