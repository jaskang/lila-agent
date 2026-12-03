import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Group, GroupSnapshot } from "@lila/protocol";

interface GroupRow {
  id: string;
  name: string;
  template_id: string | null;
  description: string | null;
  archived_at: string | null;
  created_at: string;
}

function mapGroupRow(row: GroupRow): Group {
  return {
    id: row.id,
    name: row.name,
    templateId: row.template_id,
    description: row.description,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
  };
}

export class GroupRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(): Group[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, template_id, description, archived_at, created_at
         FROM groups
         WHERE archived_at IS NULL
         ORDER BY created_at ASC`,
      )
      .all() as unknown as GroupRow[];
    return rows.map(mapGroupRow);
  }

  create(input: { name: string; templateId?: string; description?: string }): Group {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO groups (id, name, template_id, description, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, input.name, input.templateId ?? null, input.description ?? null, now);

    return {
      id,
      name: input.name,
      templateId: input.templateId ?? null,
      description: input.description ?? null,
      archivedAt: null,
      createdAt: now,
    };
  }

  openSnapshot(groupId: string): GroupSnapshot | null {
    const row = this.db
      .prepare(
        `SELECT id, name, template_id, description, archived_at, created_at
         FROM groups
         WHERE id = ?`,
      )
      .get(groupId) as unknown as GroupRow | undefined;

    if (!row) {
      return null;
    }

    return {
      group: mapGroupRow(row),
      topics: [],
      bots: [],
      messages: [],
      tasks: [],
      pendingItems: [],
      memories: [],
    };
  }
}
