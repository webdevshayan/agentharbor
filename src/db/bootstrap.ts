import { sql } from "drizzle-orm";
import type { AppDatabase } from "./index";

/**
 * Raw-DDL schema bootstrap. `npm run db:push` (drizzle-kit) is the
 * normal way to create/update tables; this bootstrap exists so tests
 * (and any embedded runtime) can guarantee the schema without shelling
 * out to drizzle-kit. Statements match src/db/schema.ts exactly.
 */
const STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id),
    name TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    cadence_sec INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    llm_provider TEXT NOT NULL DEFAULT 'mock',
    model TEXT,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS heartbeats (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id),
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    status TEXT NOT NULL,
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    created_at INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id),
    title TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    completed_at INTEGER
  );`,
  `CREATE TABLE IF NOT EXISTS blob_state (
    id TEXT PRIMARY KEY,
    agent_id TEXT NOT NULL REFERENCES agents(id),
    key TEXT NOT NULL,
    blob_url TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_agents_workspace ON agents (workspace_id);`,
  `CREATE INDEX IF NOT EXISTS idx_heartbeats_agent_started ON heartbeats (agent_id, started_at);`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_agent_status ON tasks (agent_id, status);`,
  `CREATE INDEX IF NOT EXISTS idx_blob_state_agent_key ON blob_state (agent_id, key);`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_blob_state_agent_key ON blob_state (agent_id, key);`,
];

export async function ensureSchema(db: AppDatabase): Promise<void> {
  for (const statement of STATEMENTS) {
    await db.run(sql.raw(statement));
  }
}
