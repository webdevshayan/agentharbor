import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { seedAgent, setupTestDb } from "./helpers";
import { dueAgents } from "@/lib/scheduler";
import { getDb } from "@/db";
import { heartbeats, type Agent } from "@/db/schema";

describe("scheduler dueAgents", () => {
  let neverRun: Agent;
  let fresh: Agent;
  let stale: Agent;
  let paused: Agent;

  beforeAll(async () => {
    await setupTestDb();
    neverRun = await seedAgent({ id: "agent-never-run", name: "Never Run" });
    fresh = await seedAgent({ id: "agent-fresh", name: "Fresh" });
    stale = await seedAgent({ id: "agent-stale", name: "Stale" });
    paused = await seedAgent({ id: "agent-paused", name: "Paused", status: "paused" });
  });

  it("due logic: never-run is due immediately; recent-run not due; stale-run due; paused never due", async () => {
    const now = new Date();
    // fresh ran 60s ago with a 300s cadence -> not due
    // stale ran 400s ago with a 300s cadence -> due
    await getDb().insert(heartbeats).values([
      {
        id: randomUUID(),
        agentId: fresh.id,
        startedAt: new Date(now.getTime() - 60_000),
        finishedAt: new Date(now.getTime() - 59_000),
        status: "ok",
        tokensIn: 10,
        tokensOut: 5,
        createdAt: new Date(now.getTime() - 60_000),
      },
      {
        id: randomUUID(),
        agentId: stale.id,
        startedAt: new Date(now.getTime() - 400_000),
        finishedAt: new Date(now.getTime() - 399_000),
        status: "ok",
        tokensIn: 10,
        tokensOut: 5,
        createdAt: new Date(now.getTime() - 400_000),
      },
    ]);

    const due = await dueAgents(now);
    const dueIds = due.map((a) => a.id);

    expect(dueIds).toContain(neverRun.id); // never run -> due immediately
    expect(dueIds).not.toContain(fresh.id); // ran 60s ago, cadence 300s
    expect(dueIds).toContain(stale.id); // ran 400s ago, cadence 300s
    expect(dueIds).not.toContain(paused.id); // paused agents are never due
  });

  it("a paused agent that never ran is still not due even on a later check", async () => {
    const later = new Date(Date.now() + 10 * 3600 * 1000);
    const due = await dueAgents(later);
    expect(due.map((a) => a.id)).not.toContain(paused.id);
  });
});
