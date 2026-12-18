#!/usr/bin/env node
/**
 * Standalone ULTRON database migration runner.
 * Runs idempotent SQL migrations against PostgreSQL (DATABASE_URL)
 * or local dev SQLite fallback when NODE_ENV !== 'production'.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const MIGRATION_VERSION = "001_init_memories";

async function migratePostgres(databaseUrl) {
  const { Pool } = await import("pg");
  const sslEnv = process.env.DATABASE_SSL?.trim().toLowerCase();
  const useSsl =
    sslEnv === "true" ||
    sslEnv === "require" ||
    (sslEnv !== "false" &&
      (process.env.NODE_ENV === "production" ||
        databaseUrl.includes("sslmode=require")));

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const sqlPath = path.resolve(
      process.cwd(),
      "db",
      "migrations",
      "001_init_memories.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    await pool.query(sql);
    await pool.query(
      `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
      [MIGRATION_VERSION]
    );
    console.log(`[ULTRON DB] PostgreSQL migration "${MIGRATION_VERSION}" applied.`);
  } finally {
    await pool.end();
  }
}

async function migrateSqlite(filePath) {
  const { DatabaseSync } = await import("node:sqlite");
  const resolved = path.resolve(process.cwd(), filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const db = new DatabaseSync(resolved);

  try {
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
      `INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)`
    ).run(MIGRATION_VERSION);

    console.log(
      `[ULTRON DB] Local SQLite migration "${MIGRATION_VERSION}" applied at ${resolved}.`
    );
  } finally {
    db.close();
  }
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    await migratePostgres(databaseUrl);
    return;
  }

  if (process.env.NODE_ENV === "production") {
    console.error(
      "[ULTRON DB] ERROR: DATABASE_URL is required when NODE_ENV=production."
    );
    process.exit(1);
  }

  const sqlitePath = process.env.SQLITE_DB_PATH?.trim() || "./data/ultron.sqlite";
  await migrateSqlite(sqlitePath);
}

main().catch((err) => {
  console.error("[ULTRON DB] Migration failed:", err.message);
  process.exit(1);
});
