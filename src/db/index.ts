import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

/**
 * Single libsql-backed drizzle instance, created lazily from
 * DATABASE_URL so tests can point it at a temp file DB before the
 * first call. Locally: file:local.db. In production: a remote Turso
 * URL — same code path through @libsql/client.
 */

let cached: { client: Client; db: AppDatabase } | null = null;

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (url && url.length > 0) return url;
  return "file:local.db";
}

export type AppDatabase = ReturnType<typeof drizzle<typeof schema>>;

export function getDb(): AppDatabase {
  if (!cached) {
    const url = getDatabaseUrl();
    if (!/^(file|libsql|https?):/i.test(url)) {
      throw new Error(
        `DATABASE_URL "${url}" is not a valid libsql URL. Use "file:local.db" locally or a libsql:// Turso URL in production.`,
      );
    }
    const client = createClient({
      url,
      authToken: process.env.DATABASE_AUTH_TOKEN?.trim() || undefined,
    });
    cached = { client, db: drizzle(client, { schema }) };
  }
  return cached.db;
}

export { schema };
