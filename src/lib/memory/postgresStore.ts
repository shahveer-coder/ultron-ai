import crypto from "node:crypto";
import { Pool } from "pg";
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

interface PostgresMemoryRow {
  id: string;
  user_id: string;
  category: MemoryCategory;
  content: string;
  tags: string[] | null;
  importance: number;
  approved_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
  last_accessed_at: Date | string | null;
}

const globalForPg = globalThis as unknown as {
  __ultronPgPools?: Map<string, { pool: Pool; schemaReady: Promise<void> | null }>;
};

function getPoolEntry(connectionString: string, ssl: boolean) {
  if (!globalForPg.__ultronPgPools) {
    globalForPg.__ultronPgPools = new Map();
  }
  const cacheKey = `${connectionString}::ssl=${ssl}`;
  let entry = globalForPg.__ultronPgPools.get(cacheKey);
  if (!entry) {
    const pool = new Pool({
      connectionString,
      ssl: ssl ? { rejectUnauthorized: false } : undefined,
      max: 5,
      idleTimeoutMillis: 20_000,
    });
    entry = { pool, schemaReady: null };
    globalForPg.__ultronPgPools.set(cacheKey, entry);
  }
  return entry;
}

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapRow(row: PostgresMemoryRow): MemoryRecord {
  return {
    id: row.id,
    userId: row.user_id,
    category: row.category,
    content: row.content,
    tags: Array.isArray(row.tags) ? row.tags : [],
    importance: Number(row.importance),
    approvedAt: toIso(row.approved_at) ?? new Date().toISOString(),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
    lastAccessedAt: toIso(row.last_accessed_at),
  };
}

export class PostgresMemoryRepository implements MemoryRepository {
  readonly engine = "postgres" as const;
  private readonly connectionString: string;
  private readonly ssl: boolean;

  constructor(connectionString: string, ssl: boolean) {
    this.connectionString = connectionString;
    this.ssl = ssl;
  }

  private async getPool(): Promise<Pool> {
    const entry = getPoolEntry(this.connectionString, this.ssl);
    if (!entry.schemaReady) {
      entry.schemaReady = this.ensureSchema(entry.pool).catch((err) => {
        entry.schemaReady = null;
        throw err;
      });
    }
    await entry.schemaReady;
    return entry.pool;
  }

  private async ensureSchema(pool: Pool): Promise<void> {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS memories (
        id UUID PRIMARY KEY,
        user_id TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('preference', 'fact', 'project', 'workflow')),
        content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1000),
        tags TEXT[] NOT NULL DEFAULT '{}',
        importance SMALLINT NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
        approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_accessed_at TIMESTAMPTZ
      );

      CREATE INDEX IF NOT EXISTS idx_memories_user_updated
        ON memories (user_id, updated_at DESC);

      CREATE INDEX IF NOT EXISTS idx_memories_user_importance
        ON memories (user_id, importance DESC, updated_at DESC);

      CREATE INDEX IF NOT EXISTS idx_memories_user_fts
        ON memories USING GIN (to_tsvector('english', content));
    `);

    await pool.query(
      `INSERT INTO schema_migrations (version) VALUES ('001_init_memories') ON CONFLICT (version) DO NOTHING`
    );
  }

  async list(
    userId: string,
    options: ListMemoriesOptions = {}
  ): Promise<MemoryRecord[]> {
    const pool = await this.getPool();
    const values: unknown[] = [userId];
    const conditions: string[] = ["user_id = $1"];

    if (options.category) {
      values.push(options.category);
      conditions.push(`category = $${values.length}`);
    }

    if (options.search?.trim()) {
      values.push(`%${options.search.trim()}%`);
      const idx = values.length;
      conditions.push(
        `(content ILIKE $${idx} OR array_to_string(tags, ' ') ILIKE $${idx})`
      );
    }

    const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
    values.push(limit);

    const result = await pool.query<PostgresMemoryRow>(
      `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
       FROM memories
       WHERE ${conditions.join(" AND ")}
       ORDER BY updated_at DESC
       LIMIT $${values.length}`,
      values
    );

    return result.rows.map(mapRow);
  }

  async getById(userId: string, id: string): Promise<MemoryRecord | null> {
    const pool = await this.getPool();
    const result = await pool.query<PostgresMemoryRow>(
      `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
       FROM memories
       WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async create(userId: string, input: CreateMemoryInput): Promise<MemoryRecord> {
    assertNoSecrets(input.content, input.tags);
    const pool = await this.getPool();
    const id = crypto.randomUUID();

    const result = await pool.query<PostgresMemoryRow>(
      `INSERT INTO memories (id, user_id, category, content, tags, importance)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at`,
      [id, userId, input.category, input.content, input.tags, input.importance]
    );

    return mapRow(result.rows[0]);
  }

  async update(
    userId: string,
    id: string,
    patch: UpdateMemoryInput
  ): Promise<MemoryRecord | null> {
    if (patch.content !== undefined || patch.tags !== undefined) {
      assertNoSecrets(patch.content ?? "", patch.tags ?? []);
    }

    const pool = await this.getPool();
    const sets: string[] = ["updated_at = NOW()"];
    const values: unknown[] = [];

    if (patch.category !== undefined) {
      values.push(patch.category);
      sets.push(`category = $${values.length}`);
    }
    if (patch.content !== undefined) {
      values.push(patch.content);
      sets.push(`content = $${values.length}`);
    }
    if (patch.tags !== undefined) {
      values.push(patch.tags);
      sets.push(`tags = $${values.length}`);
    }
    if (patch.importance !== undefined) {
      values.push(patch.importance);
      sets.push(`importance = $${values.length}`);
    }

    values.push(id, userId);
    const idIdx = values.length - 1;
    const userIdx = values.length;

    const result = await pool.query<PostgresMemoryRow>(
      `UPDATE memories
       SET ${sets.join(", ")}
       WHERE id = $${idIdx} AND user_id = $${userIdx}
       RETURNING id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at`,
      values
    );

    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const pool = await this.getPool();
    const result = await pool.query(
      `DELETE FROM memories WHERE id = $1 AND user_id = $2`,
      [id, userId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async retrieveRelevant(
    userId: string,
    queryText: string,
    limit = 6
  ): Promise<MemoryRecord[]> {
    const pool = await this.getPool();
    const result = await pool.query<PostgresMemoryRow>(
      `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
       FROM memories
       WHERE user_id = $1
       ORDER BY importance DESC, updated_at DESC
       LIMIT 100`,
      [userId]
    );

    const ranked = rankRelevantMemories(
      result.rows.map(mapRow),
      queryText,
      limit
    );

    if (ranked.length > 0) {
      const ids = ranked.map((m) => m.id);
      await pool.query(
        `UPDATE memories SET last_accessed_at = NOW() WHERE user_id = $1 AND id = ANY($2::uuid[])`,
        [userId, ids]
      );
    }

    return ranked;
  }
}
