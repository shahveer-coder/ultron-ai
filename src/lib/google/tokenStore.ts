import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Pool } from "pg";
import { decryptPayload, encryptPayload } from "@/lib/auth/crypto";
import { getDatabaseConfig, MissingEnvError } from "@/lib/env";

export interface GoogleTokenRecord {
  userId: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string;
  scope: string;
  email: string | null;
  updatedAt: string;
}

interface StoredPayload {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string;
  scope: string;
  email: string | null;
}

interface SqliteTokenRow {
  user_id: string;
  payload: string;
  updated_at: string;
}

interface PostgresTokenRow {
  user_id: string;
  payload: string;
  updated_at: Date | string;
}

const globalForGooglePools = globalThis as unknown as {
  __ultronGooglePools?: Map<string, { pool: Pool; schemaReady: Promise<void> | null }>;
};

function getPoolEntry(connectionString: string, ssl: boolean) {
  if (!globalForGooglePools.__ultronGooglePools) {
    globalForGooglePools.__ultronGooglePools = new Map();
  }
  const cacheKey = `${connectionString}::ssl=${ssl}`;
  let entry = globalForGooglePools.__ultronGooglePools.get(cacheKey);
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
    globalForGooglePools.__ultronGooglePools.set(cacheKey, entry);
  }
  return entry;
}

async function ensurePostgresSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS google_oauth_tokens (
      user_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
    CREATE TABLE IF NOT EXISTS google_oauth_tokens (
      user_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  return db;
}

function getTokenEncryptionSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new MissingEnvError("SESSION_SECRET");
  }
  return secret;
}

function encryptTokens(record: GoogleTokenRecord): string {
  const sessionSecret = getTokenEncryptionSecret();
  const payload: StoredPayload = {
    accessToken: record.accessToken,
    refreshToken: record.refreshToken,
    expiresAt: record.expiresAt,
    scope: record.scope,
    email: record.email,
  };
  return encryptPayload(payload, sessionSecret);
}

function decryptTokens(userId: string, encrypted: string, updatedAt: string): GoogleTokenRecord | null {
  const sessionSecret = getTokenEncryptionSecret();
  const payload = decryptPayload<StoredPayload>(encrypted, sessionSecret);
  if (!payload || typeof payload.accessToken !== "string") {
    return null;
  }

  return {
    userId,
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken ?? null,
    expiresAt: payload.expiresAt,
    scope: payload.scope ?? "",
    email: payload.email ?? null,
    updatedAt,
  };
}

export async function saveGoogleTokens(record: GoogleTokenRecord): Promise<void> {
  const encrypted = encryptTokens(record);
  const updatedAt = new Date().toISOString();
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
      `INSERT INTO google_oauth_tokens (user_id, payload, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id)
       DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
      [record.userId, encrypted]
    );
    return;
  }

  const db = openSqlite(config.filePath);
  try {
    db.prepare(
      `INSERT INTO google_oauth_tokens (user_id, payload, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (user_id)
       DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`
    ).run(record.userId, encrypted, updatedAt);
  } finally {
    db.close();
  }
}

export async function getGoogleTokens(userId: string): Promise<GoogleTokenRecord | null> {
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
    const result = await entry.pool.query<PostgresTokenRow>(
      `SELECT user_id, payload, updated_at FROM google_oauth_tokens WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0];
    if (!row) return null;
    const updatedAt =
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : new Date(row.updated_at).toISOString();
    return decryptTokens(row.user_id, row.payload, updatedAt);
  }

  const db = openSqlite(config.filePath);
  try {
    const row = db
      .prepare(
        `SELECT user_id, payload, updated_at FROM google_oauth_tokens WHERE user_id = ?`
      )
      .get(userId) as unknown as SqliteTokenRow | undefined;
    if (!row) return null;
    return decryptTokens(row.user_id, row.payload, row.updated_at);
  } finally {
    db.close();
  }
}

export async function deleteGoogleTokens(userId: string): Promise<void> {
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
      `DELETE FROM google_oauth_tokens WHERE user_id = $1`,
      [userId]
    );
    return;
  }

  const db = openSqlite(config.filePath);
  try {
    db.prepare(`DELETE FROM google_oauth_tokens WHERE user_id = ?`).run(userId);
  } finally {
    db.close();
  }
}
