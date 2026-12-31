import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * AgentHarbor data model (drizzle / SQLite via libsql).
 * Timestamps are stored as INTEGER unix epoch milliseconds
 * (drizzle mode: "timestamp_ms") so comparisons are plain integers
 * both in SQL and in the heartbeat scheduler.
 */

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const agentStatus = ["active", "paused"] as const;
export const heartbeatStatus = ["ok", "error"] as const;
export const taskStatus = ["pending", "done", "failed"] as const;

export const agents = sqliteTable(
  "agents",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    name: text("name").notNull(),
    systemPrompt: text("system_prompt").notNull(),
    cadenceSec: integer("cadence_sec").notNull(),
    status: text("status").notNull().default("active"),
    llmProvider: text("llm_provider").notNull().default("mock"),
    model: text("model"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("idx_agents_workspace").on(t.workspaceId)],
);

export const heartbeats = sqliteTable(
  "heartbeats",
  {
    id: text("id").primaryKey(),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
    status: text("status").notNull(),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    error: text("error"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("idx_heartbeats_agent_started").on(t.agentId, t.startedAt)],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    title: text("title").notNull(),
    status: text("status").notNull().default("pending"),
    payloadJson: text("payload_json").notNull().default("{}"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("idx_tasks_agent_status").on(t.agentId, t.status)],
);

/**
 * Index of per-agent blobs held in the blob store (Vercel Blob when
 * BLOB_READ_WRITE_TOKEN is set, local .data/blobs fallback otherwise).
 * `key` is a logical name, e.g. "memory" or "secrets".
 */
export const blobState = sqliteTable(
  "blob_state",
  {
    id: text("id").primaryKey(),
    agentId: text("agent_id")
      .notNull()
      .references(() => agents.id),
    key: text("key").notNull(),
    blobUrl: text("blob_url").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("idx_blob_state_agent_key").on(t.agentId, t.key),
    uniqueIndex("uq_blob_state_agent_key").on(t.agentId, t.key),
  ],
);

export type Workspace = typeof workspaces.$inferSelect;
export type Agent = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;
export type Heartbeat = typeof heartbeats.$inferSelect;
export type NewHeartbeat = typeof heartbeats.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type BlobStateRow = typeof blobState.$inferSelect;
