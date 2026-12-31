import { eq, sql } from "drizzle-orm";
import { agents, type Agent } from "@/db/schema";
import { getDb } from "@/db";

/**
 * Heartbeat scheduler: which active agents are due for a cycle right now.
 *
 * An agent is due when it has never run, or when
 * (now - last heartbeat started_at) >= cadence_sec.
 */

export async function dueAgents(now: Date = new Date()): Promise<Agent[]> {
  const db = getDb();
  const nowMs = now.getTime();
  // Correlated subquery written with literal table aliases: drizzle renders
  // interpolated columns unqualified in single-table selects, which would
  // resolve "id" to the inner table instead of the outer agents row.
  const rows = await db
    .select({
      agent: agents,
      lastStartedMs: sql<number | null>`(select max(h.started_at) from heartbeats h where h.agent_id = agents.id)`,
    })
    .from(agents)
    .where(eq(agents.status, "active"));

  return rows
    .filter(({ agent, lastStartedMs }) => {
      if (lastStartedMs === null || lastStartedMs === undefined) return true; // never run: due immediately
      return nowMs - lastStartedMs >= agent.cadenceSec * 1000;
    })
    .map(({ agent }) => agent);
}
