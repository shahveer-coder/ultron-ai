import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isProductionEnv } from "@/lib/env";
import { rankRelevantMemories } from "@/lib/memory/relevance";
import { assertNoSecrets } from "@/lib/memory/secretGuard";
import type {
  CreateMemoryInput,
  ListMemoriesOptions,
  MemoryCategory,
  MemoryRecord,
  MemoryRepository,
  UpdateMemoryInput,
} from "@/lib/memory/types";

interface SqliteMemoryRow {
  id: string;
  user_id: string;
  category: MemoryCategory;
  content: string;
  tags: string;
  importance: number;
  approved_at: string;
  created_at: string;
  updated_at: string;
  last_accessed_at: string | null;
}

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((t): t is string => typeof t === "string")
      : [];
  } catch {
    return [];
  }
}

function mapRow(row: SqliteMemoryRow): MemoryRecord {
  return {
    id: row.id,
    userId: row.user_id,
    category: row.category,
    content: row.content,
    tags: parseTags(row.tags),
    importance: Number(row.importance),
    approvedAt: row.approved_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastAccessedAt: row.last_accessed_at,
  };
}

/**
 * Local development SQLite fallback repository.
 * Must NEVER be used in production.
 */
export class SqliteMemoryRepository implements MemoryRepository {
  readonly engine = "sqlite" as const;
  private readonly filePath: string;

  constructor(filePath: string) {
    if (isProductionEnv()) {
      throw new Error(
        "SQLite memory fallback is strictly disabled in production. Configure DATABASE_URL."
      );
    }
    this.filePath =
      filePath === ":memory:" ? filePath : path.resolve(process.cwd(), filePath);
  }

  private openDb(): DatabaseSync {
    if (isProductionEnv()) {
      throw new Error(
        "SQLite memory fallback is strictly disabled in production."
      );
    }

    if (this.filePath !== ":memory:") {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    }

    const db = new DatabaseSync(this.filePath);
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('preference', 'fact', 'project', 'workflow')),
        content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 1000),
        tags TEXT NOT NULL DEFAULT '[]',
        importance INTEGER NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
        approved_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_accessed_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_memories_user_updated
        ON memories (user_id, updated_at DESC);
    `);
    db.prepare(
      `INSERT OR IGNORE INTO schema_migrations (version) VALUES ('001_init_memories')`
    ).run();

    return db;
  }

  async list(
    userId: string,
    options: ListMemoriesOptions = {}
  ): Promise<MemoryRecord[]> {
    const db = this.openDb();
    try {
      const conditions: string[] = ["user_id = ?"];
      const params: Array<string | number> = [userId];

      if (options.category) {
        conditions.push("category = ?");
        params.push(options.category);
      }

      if (options.search?.trim()) {
        const pattern = `%${options.search.trim()}%`;
        conditions.push("(content LIKE ? OR tags LIKE ?)");
        params.push(pattern, pattern);
      }

      const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
      params.push(limit);

      const rows = db
        .prepare(
          `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
           FROM memories
           WHERE ${conditions.join(" AND ")}
           ORDER BY updated_at DESC
           LIMIT ?`
        )
        .all(...params) as unknown as SqliteMemoryRow[];

      return rows.map(mapRow);
    } finally {
      db.close();
    }
  }

  async getById(userId: string, id: string): Promise<MemoryRecord | null> {
    const db = this.openDb();
    try {
      const row = db
        .prepare(
          `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
           FROM memories
           WHERE id = ? AND user_id = ?`
        )
        .get(id, userId) as unknown as SqliteMemoryRow | undefined;

      return row ? mapRow(row) : null;
    } finally {
      db.close();
    }
  }

  async create(userId: string, input: CreateMemoryInput): Promise<MemoryRecord> {
    assertNoSecrets(input.content, input.tags);
    const db = this.openDb();
    try {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const tagsJson = JSON.stringify(input.tags);

      db.prepare(
        `INSERT INTO memories (id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      ).run(
        id,
        userId,
        input.category,
        input.content,
        tagsJson,
        input.importance,
        now,
        now,
        now
      );

      return {
        id,
        userId,
        category: input.category,
        content: input.content,
        tags: [...input.tags],
        importance: input.importance,
        approvedAt: now,
        createdAt: now,
        updatedAt: now,
        lastAccessedAt: null,
      };
    } finally {
      db.close();
    }
  }

  async update(
    userId: string,
    id: string,
    patch: UpdateMemoryInput
  ): Promise<MemoryRecord | null> {
    if (patch.content !== undefined || patch.tags !== undefined) {
      assertNoSecrets(patch.content ?? "", patch.tags ?? []);
    }

    const db = this.openDb();
    try {
      const existing = db
        .prepare(`SELECT id FROM memories WHERE id = ? AND user_id = ?`)
        .get(id, userId);

      if (!existing) {
        return null;
      }

      const now = new Date().toISOString();
      const sets: string[] = ["updated_at = ?"];
      const params: Array<string | number> = [now];

      if (patch.category !== undefined) {
        sets.push("category = ?");
        params.push(patch.category);
      }
      if (patch.content !== undefined) {
        sets.push("content = ?");
        params.push(patch.content);
      }
      if (patch.tags !== undefined) {
        sets.push("tags = ?");
        params.push(JSON.stringify(patch.tags));
      }
      if (patch.importance !== undefined) {
        sets.push("importance = ?");
        params.push(patch.importance);
      }

      params.push(id, userId);
      db.prepare(
        `UPDATE memories SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`
      ).run(...params);

      const updated = db
        .prepare(
          `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
           FROM memories WHERE id = ? AND user_id = ?`
        )
        .get(id, userId) as unknown as SqliteMemoryRow | undefined;

      return updated ? mapRow(updated) : null;
    } finally {
      db.close();
    }
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const db = this.openDb();
    try {
      const result = db
        .prepare(`DELETE FROM memories WHERE id = ? AND user_id = ?`)
        .run(id, userId);
      return Number(result.changes) > 0;
    } finally {
      db.close();
    }
  }

  async retrieveRelevant(
    userId: string,
    queryText: string,
    limit = 6
  ): Promise<MemoryRecord[]> {
    const db = this.openDb();
    try {
      const rows = db
        .prepare(
          `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
           FROM memories
           WHERE user_id = ?
           ORDER BY importance DESC, updated_at DESC
           LIMIT 100`
        )
        .all(userId) as unknown as SqliteMemoryRow[];

      const ranked = rankRelevantMemories(rows.map(mapRow), queryText, limit);
      if (ranked.length > 0) {
        const now = new Date().toISOString();
        const stmt = db.prepare(
          `UPDATE memories SET last_accessed_at = ? WHERE id = ? AND user_id = ?`
        );
        for (const mem of ranked) {
          stmt.run(now, mem.id, userId);
        }
      }

      return ranked;
    } finally {
      db.close();
    }
  }
}
