import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { ensureSchema } from "@/db/bootstrap";
import { agents, workspaces, type Agent } from "@/db/schema";

/**
 * Test scaffolding. Each vitest file runs in an isolated module registry,
 * so setting DATABASE_URL before the first getDb() call gives every file
 * its own temp libsql database.
 */

export function freshTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export async function setupTestDb(): Promise<AppDatabase> {
  process.env.DATABASE_URL = `file:${join(freshTempDir("agentharbor-test-"), "test.db")}`;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const db = getDb();
  await ensureSchema(db);
  return db;
}

export function useTempBlobDir(): string {
  const dir = freshTempDir("agentharbor-blobs-");
  process.env.AGENTHARBOR_BLOB_DIR = dir;
  return dir;
}

export interface SeedAgentOptions {
  id?: string;
  name?: string;
  systemPrompt?: string;
  cadenceSec?: number;
  status?: string;
  llmProvider?: string;
  model?: string | null;
}

/**
 * Seeds an agent (plus its workspace) into the current test database.
 * Must be called after setupTestDb() so DATABASE_URL points at the temp DB.
 */
export async function seedAgent(opts: SeedAgentOptions = {}): Promise<Agent> {
  const db = getDb();
  const workspaceId = "ws-test";
  await db
    .insert(workspaces)
    .values({ id: workspaceId, name: "test-workspace", createdAt: new Date() })
    .onConflictDoNothing();

  const values = {
    id: opts.id ?? randomUUID(),
    workspaceId,
    name: opts.name ?? "Test Agent",
    systemPrompt: opts.systemPrompt ?? "Objective: Test the heartbeat loop end to end.",
    cadenceSec: opts.cadenceSec ?? 300,
    status: opts.status ?? "active",
    llmProvider: opts.llmProvider ?? "mock",
    model: opts.model ?? null,
    createdAt: new Date(),
  };
  await db.insert(agents).values(values);
  const rows = await db.select().from(agents).where(eq(agents.id, values.id));
  if (!rows[0]) throw new Error("seedAgent: agent row missing after insert");
  return rows[0];
}
