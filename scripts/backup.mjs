#!/usr/bin/env node
/**
 * Straightforward ULTRON Memory backup/export utility.
 * Exports all stored memories to a timestamped JSON file (or --out <path>).
 * Never stores passcodes or secrets (none exist in the memories table).
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

async function exportPostgres(databaseUrl) {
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
    const res = await pool.query(
      `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
       FROM memories ORDER BY created_at ASC`
    );
    return { engine: "postgres", rows: res.rows };
  } finally {
    await pool.end();
  }
}

async function exportSqlite(filePath) {
  const { DatabaseSync } = await import("node:sqlite");
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    return { engine: "sqlite", rows: [] };
  }
  const db = new DatabaseSync(resolved, { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT id, user_id, category, content, tags, importance, approved_at, created_at, updated_at, last_accessed_at
         FROM memories ORDER BY created_at ASC`
      )
      .all()
      .map((row) => ({
        ...row,
        tags: JSON.parse(typeof row.tags === "string" ? row.tags : "[]"),
      }));
    return { engine: "sqlite", rows };
  } finally {
    db.close();
  }
}

async function main() {
  const outFlagIdx = process.argv.indexOf("--out");
  const defaultOut = `./data/backup-memories-${new Date()
    .toISOString()
    .replace(/[:.]/g, "-")}.json`;
  const outPath = path.resolve(
    process.cwd(),
    outFlagIdx !== -1 && process.argv[outFlagIdx + 1]
      ? process.argv[outFlagIdx + 1]
      : defaultOut
  );

  const databaseUrl = process.env.DATABASE_URL?.trim();
  let result;

  if (databaseUrl) {
    result = await exportPostgres(databaseUrl);
  } else if (process.env.NODE_ENV === "production") {
    console.error("[ULTRON BACKUP] ERROR: DATABASE_URL is required in production.");
    process.exit(1);
  } else {
    const sqlitePath = process.env.SQLITE_DB_PATH?.trim() || "./data/ultron.sqlite";
    result = await exportSqlite(sqlitePath);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        engine: result.engine,
        count: result.rows.length,
        memories: result.rows,
      },
      null,
      2
    ),
    "utf8"
  );

  console.log(
    `[ULTRON BACKUP] Exported ${result.rows.length} memories (${result.engine}) -> ${outPath}`
  );
}

main().catch((err) => {
  console.error("[ULTRON BACKUP] Failed:", err.message);
  process.exit(1);
});
