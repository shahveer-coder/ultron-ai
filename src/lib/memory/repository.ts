import { getDatabaseConfig } from "@/lib/env";
import { PostgresMemoryRepository } from "@/lib/memory/postgresStore";
import type { MemoryRepository } from "@/lib/memory/types";

export async function getMemoryRepository(): Promise<MemoryRepository> {
  const config = getDatabaseConfig();

  if (config.mode === "postgres") {
    return new PostgresMemoryRepository(config.databaseUrl, config.ssl);
  }

  // Dynamic import ensures SQLite is only loaded in non-production dev/test.
  const { SqliteMemoryRepository } = await import("@/lib/memory/sqliteStore");
  return new SqliteMemoryRepository(config.filePath);
}
