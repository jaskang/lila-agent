import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Space, SpaceSnapshot } from "@lila/protocol";

interface SpaceRow {
  id: string;
  name: string;
  template_id: string | null;
  description: string | null;
  archived_at: string | null;
  created_at: string;
}

function mapSpaceRow(row: SpaceRow): Space {
  return {
    id: row.id,
    name: row.name,
    templateId: row.template_id,
    description: row.description,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
  };
}

export class SpaceRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  list(): Space[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, template_id, description, archived_at, created_at
         FROM spaces
         WHERE archived_at IS NULL
         ORDER BY created_at ASC`,
      )
      .all() as unknown as SpaceRow[];
    return rows.map(mapSpaceRow);
  }

  create(input: { name: string; templateId?: string; description?: string }): Space {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO spaces (id, name, template_id, description, created_at)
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

  openSnapshot(spaceId: string): SpaceSnapshot | null {
    const row = this.db
      .prepare(
        `SELECT id, name, template_id, description, archived_at, created_at
         FROM spaces
         WHERE id = ?`,
      )
      .get(spaceId) as unknown as SpaceRow | undefined;

    if (!row) {
      return null;
    }

    return {
      space: mapSpaceRow(row),
      topics: [],
      bots: [],
      messages: [],
      tasks: [],
      pendingItems: [],
      memories: [],
    };
  }
}
