import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { agents, heartbeats, tasks, workspaces, type Agent, type Heartbeat, type Task } from "@/db/schema";
import { readAgentMemory, type StoredAgentMemory } from "./memory";

/**
 * Read-model queries for the dashboard pages. All server components read
 * through these so the pages stay thin and the SQL lives in one place.
 */

export interface AgentListRow {
  id: string;
  workspaceId: string;
  name: string;
  status: string;
  llmProvider: string;
  model: string | null;
  cadenceSec: number;
  createdAt: Date;
  lastStartedAt: Date | null;
  lastStatus: string | null;
  lastError: string | null;
  pendingTasks: number;
}

export async function listAgentsWithState(workspaceId?: string): Promise<AgentListRow[]> {
  const db = getDb();
  // Correlated subqueries use literal table aliases (see scheduler.ts note):
  // drizzle renders interpolated columns unqualified in single-table selects.
  const selection = {
    id: agents.id,
    workspaceId: agents.workspaceId,
    name: agents.name,
    status: agents.status,
    llmProvider: agents.llmProvider,
    model: agents.model,
    cadenceSec: agents.cadenceSec,
    createdAt: agents.createdAt,
    lastStartedMs: sql<number | null>`(select max(h.started_at) from heartbeats h where h.agent_id = agents.id)`,
    lastStatus: sql<string | null>`(select h.status from heartbeats h where h.agent_id = agents.id order by h.started_at desc limit 1)`,
    lastError: sql<string | null>`(select h.error from heartbeats h where h.agent_id = agents.id order by h.started_at desc limit 1)`,
    pendingTasks: sql<number>`(select count(*) from tasks t where t.agent_id = agents.id and t.status = 'pending')`,
  };

  const rows = workspaceId
    ? await db
        .select(selection)
        .from(agents)
        .where(eq(agents.workspaceId, workspaceId))
        .orderBy(desc(agents.createdAt))
    : await db.select(selection).from(agents).orderBy(desc(agents.createdAt));

  return rows.map((r) => ({
    id: r.id,
    workspaceId: r.workspaceId,
    name: r.name,
    status: r.status,
    llmProvider: r.llmProvider,
    model: r.model,
    cadenceSec: r.cadenceSec,
    createdAt: r.createdAt,
    lastStartedAt: r.lastStartedMs === null || r.lastStartedMs === undefined ? null : new Date(r.lastStartedMs),
    lastStatus: r.lastStatus,
    lastError: r.lastError,
    pendingTasks: Number(r.pendingTasks ?? 0),
  }));
}

export interface DashboardStats {
  activeAgents: number;
  totalAgents: number;
  heartbeats24h: number;
  tokens24h: number;
  erroringAgents: number;
}

export async function getDashboardStats(agentRows: AgentListRow[]): Promise<DashboardStats> {
  const db = getDb();
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000);
  const [agg] = await db
    .select({
      count: sql<number>`count(*)`,
      tokens: sql<number>`coalesce(sum(${heartbeats.tokensIn} + ${heartbeats.tokensOut}), 0)`,
    })
    .from(heartbeats)
    .where(gte(heartbeats.startedAt, cutoff));

  return {
    activeAgents: agentRows.filter((a) => a.status === "active").length,
    totalAgents: agentRows.length,
    heartbeats24h: Number(agg?.count ?? 0),
    tokens24h: Number(agg?.tokens ?? 0),
    erroringAgents: agentRows.filter((a) => a.status === "active" && a.lastStatus === "error").length,
  };
}

export interface AgentDetail {
  agent: Agent;
  heartbeats: Heartbeat[];
  tasks: Task[];
  spend: {
    tokens24h: number;
    tokensAll: number;
    heartbeats24h: number;
    heartbeatsAll: number;
    okCount: number;
    errorCount: number;
  };
  memory: StoredAgentMemory | null;
}

export async function getAgentDetail(id: string): Promise<AgentDetail | null> {
  const db = getDb();
  const agentRows = await db.select().from(agents).where(eq(agents.id, id)).limit(1);
  const agent = agentRows[0];
  if (!agent) return null;

  const [hb, taskRows, totalAgg, dayAgg] = await Promise.all([
    db
      .select()
      .from(heartbeats)
      .where(eq(heartbeats.agentId, id))
      .orderBy(desc(heartbeats.startedAt))
      .limit(20),
    db.select().from(tasks).where(eq(tasks.agentId, id)).orderBy(desc(tasks.createdAt)).limit(50),
    db
      .select({
        count: sql<number>`count(*)`,
        tokens: sql<number>`coalesce(sum(${heartbeats.tokensIn} + ${heartbeats.tokensOut}), 0)`,
        ok: sql<number>`coalesce(sum(case when ${heartbeats.status} = 'ok' then 1 else 0 end), 0)`,
        errors: sql<number>`coalesce(sum(case when ${heartbeats.status} = 'error' then 1 else 0 end), 0)`,
      })
      .from(heartbeats)
      .where(eq(heartbeats.agentId, id)),
    db
      .select({
        count: sql<number>`count(*)`,
        tokens: sql<number>`coalesce(sum(${heartbeats.tokensIn} + ${heartbeats.tokensOut}), 0)`,
      })
      .from(heartbeats)
      .where(and(eq(heartbeats.agentId, id), gte(heartbeats.startedAt, new Date(Date.now() - 24 * 3600 * 1000)))),
  ]);

  const memory = await readAgentMemory(id);

  return {
    agent,
    heartbeats: hb,
    tasks: taskRows,
    spend: {
      tokens24h: Number(dayAgg[0]?.tokens ?? 0),
      tokensAll: Number(totalAgg[0]?.tokens ?? 0),
      heartbeats24h: Number(dayAgg[0]?.count ?? 0),
      heartbeatsAll: Number(totalAgg[0]?.count ?? 0),
      okCount: Number(totalAgg[0]?.ok ?? 0),
      errorCount: Number(totalAgg[0]?.errors ?? 0),
    },
    memory,
  };
}

export const DEFAULT_WORKSPACE_ID = "ws-default";
export const DEFAULT_WORKSPACE_NAME = "default";

export async function getOrCreateDefaultWorkspace() {
  const db = getDb();
  const existing = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, DEFAULT_WORKSPACE_ID))
    .limit(1);
  if (existing[0]) return existing[0];
  await db
    .insert(workspaces)
    .values({ id: DEFAULT_WORKSPACE_ID, name: DEFAULT_WORKSPACE_NAME, createdAt: new Date() })
    .onConflictDoNothing();
  const created = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.id, DEFAULT_WORKSPACE_ID))
    .limit(1);
  return created[0];
}

/** Resolve a workspace by id or name; falls back to the default workspace. */
export async function resolveWorkspace(idOrName?: string | null) {
  const db = getDb();
  if (idOrName) {
    const byId = await db.select().from(workspaces).where(eq(workspaces.id, idOrName)).limit(1);
    if (byId[0]) return byId[0];
    const byName = await db.select().from(workspaces).where(eq(workspaces.name, idOrName)).limit(1);
    if (byName[0]) return byName[0];
  }
  return getOrCreateDefaultWorkspace();
}
