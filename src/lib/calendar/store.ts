import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Pool } from "pg";
import { getDatabaseConfig } from "@/lib/env";

export interface LocalCalendarEvent {
  id: string;
  userId: string;
  title: string;
  description: string | null;
  location: string | null;
  start: string;
  end: string;
  timeZone: string | null;
  createdAt: string;
}

export interface CreateLocalEventInput {
  summary: string;
  startTime: string;
  endTime: string;
  timeZone?: string;
  description?: string;
  location?: string;
}

export interface ListLocalEventsOptions {
  timeMin?: string;
  timeMax?: string;
  maxResults?: number;
  query?: string;
}

interface SqliteEventRow {
  id: string;
  user_id: string;
  summary: string;
  description: string | null;
  location: string | null;
  start_time: string;
  end_time: string;
  time_zone: string | null;
  created_at: string;
}

interface PostgresEventRow {
  id: string;
  user_id: string;
  summary: string;
  description: string | null;
  location: string | null;
  start_time: string;
  end_time: string;
  time_zone: string | null;
  created_at: Date | string;
}

const globalForCalendarPools = globalThis as unknown as {
  __ultronCalendarPools?: Map<
    string,
    { pool: Pool; schemaReady: Promise<void> | null }
  >;
};

function getPoolEntry(connectionString: string, ssl: boolean) {
  if (!globalForCalendarPools.__ultronCalendarPools) {
    globalForCalendarPools.__ultronCalendarPools = new Map();
  }
  const cacheKey = `${connectionString}::ssl=${ssl}`;
  let entry = globalForCalendarPools.__ultronCalendarPools.get(cacheKey);
  if (!entry) {
    entry = {
      pool: new Pool({
        connectionString,
        ssl: ssl ? { rejectUnauthorized: false } : undefined,
        max: 3,
        idleTimeoutMillis: 20_000,
      }),
      schemaReady: null,
    };
    globalForCalendarPools.__ultronCalendarPools.set(cacheKey, entry);
  }
  return entry;
}

async function ensurePostgresSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS local_calendar_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      description TEXT,
      location TEXT,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      time_zone TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

function openSqlite(filePath: string): DatabaseSync {
  const resolved =
    filePath === ":memory:" ? filePath : path.resolve(process.cwd(), filePath);
  if (resolved !== ":memory:") {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const db = new DatabaseSync(resolved);
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_calendar_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      description TEXT,
      location TEXT,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      time_zone TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_local_calendar_user_start
      ON local_calendar_events (user_id, start_time);
  `);
  return db;
}

function mapSqliteRow(row: SqliteEventRow): LocalCalendarEvent {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.summary,
    description: row.description,
    location: row.location,
    start: row.start_time,
    end: row.end_time,
    timeZone: row.time_zone,
    createdAt: row.created_at,
  };
}

function mapPostgresRow(row: PostgresEventRow): LocalCalendarEvent {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.summary,
    description: row.description,
    location: row.location,
    start: row.start_time,
    end: row.end_time,
    timeZone: row.time_zone,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export async function createLocalEvent(
  userId: string,
  input: CreateLocalEventInput
): Promise<LocalCalendarEvent> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const record: LocalCalendarEvent = {
    id,
    userId,
    title: input.summary,
    description: input.description ?? null,
    location: input.location ?? null,
    start: input.startTime,
    end: input.endTime,
    timeZone: input.timeZone ?? null,
    createdAt: now,
  };

  const config = getDatabaseConfig();
  if (config.mode === "postgres") {
    const entry = getPoolEntry(config.databaseUrl, config.ssl);
    if (!entry.schemaReady) {
      entry.schemaReady = ensurePostgresSchema(entry.pool).catch((error) => {
        entry.schemaReady = null;
        throw error;
      });
    }
    await entry.schemaReady;
    await entry.pool.query(
      `INSERT INTO local_calendar_events
        (id, user_id, summary, description, location, start_time, end_time, time_zone, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())`,
      [
        record.id,
        userId,
        record.title,
        record.description,
        record.location,
        record.start,
        record.end,
        record.timeZone,
      ]
    );
    return record;
  }

  const db = openSqlite(config.filePath);
  try {
    db.prepare(
      `INSERT INTO local_calendar_events
        (id, user_id, summary, description, location, start_time, end_time, time_zone, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      record.id,
      userId,
      record.title,
      record.description,
      record.location,
      record.start,
      record.end,
      record.timeZone,
      now
    );
  } finally {
    db.close();
  }
  return record;
}

export async function listLocalEvents(
  userId: string,
  options: ListLocalEventsOptions = {}
): Promise<LocalCalendarEvent[]> {
  const limit = Math.min(Math.max(options.maxResults ?? 25, 1), 100);
  const timeMin = options.timeMin ?? new Date().toISOString();
  const timeMax =
    options.timeMax ??
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const query = options.query?.trim().toLowerCase() ?? "";

  const config = getDatabaseConfig();
  if (config.mode === "postgres") {
    const entry = getPoolEntry(config.databaseUrl, config.ssl);
    if (!entry.schemaReady) {
      entry.schemaReady = ensurePostgresSchema(entry.pool).catch((error) => {
        entry.schemaReady = null;
        throw error;
      });
    }
    await entry.schemaReady;
    const result = await entry.pool.query<PostgresEventRow>(
      `SELECT id, user_id, summary, description, location, start_time, end_time, time_zone, created_at
       FROM local_calendar_events
       WHERE user_id = $1 AND end_time >= $2 AND start_time <= $3
         AND ($4 = '' OR lower(summary) LIKE '%' || $4 || '%')
       ORDER BY start_time ASC
       LIMIT $5`,
      [userId, timeMin, timeMax, query, limit]
    );
    return result.rows.map(mapPostgresRow);
  }

  const db = openSqlite(config.filePath);
  try {
    const conditions = ["user_id = ?", "end_time >= ?", "start_time <= ?"];
    const params: Array<string | number> = [userId, timeMin, timeMax];
    if (query) {
      conditions.push("lower(summary) LIKE ?");
      params.push(`%${query}%`);
    }
    params.push(limit);

    const rows = db
      .prepare(
        `SELECT id, user_id, summary, description, location, start_time, end_time, time_zone, created_at
         FROM local_calendar_events
         WHERE ${conditions.join(" AND ")}
         ORDER BY start_time ASC
         LIMIT ?`
      )
      .all(...params) as unknown as SqliteEventRow[];
    return rows.map(mapSqliteRow);
  } finally {
    db.close();
  }
}
