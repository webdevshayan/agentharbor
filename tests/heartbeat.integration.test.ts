import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { seedAgent, setupTestDb, useTempBlobDir } from "./helpers";
import { runHeartbeat, type HeartbeatOutcome } from "@/lib/heartbeat";
import { readAgentMemory } from "@/lib/memory";
import { getDb } from "@/db";
import { heartbeats, tasks, type Agent, type Heartbeat } from "@/db/schema";
import { eq } from "drizzle-orm";
import type { LLMClient } from "@/lib/llm";

async function seedTasks(agentId: string, titles: string[]): Promise<void> {
  const base = Date.now();
  await getDb().insert(tasks).values(
    titles.map((title, i) => ({
      id: randomUUID(),
      agentId,
      title,
      status: "pending",
      payloadJson: JSON.stringify({ step: i + 1, goal: `Do ${title.toLowerCase()}` }),
      createdAt: new Date(base + i * 1000), // stable ordering: title[0] first
    })),
  );
}

async function heartbeatRows(agentId: string): Promise<Heartbeat[]> {
  return getDb().select().from(heartbeats).where(eq(heartbeats.agentId, agentId));
}

describe("heartbeat engine (MockLLM + temp DB, full loop)", () => {
  let agent: Agent;
  let taskTitles: string[];

  beforeAll(async () => {
    await setupTestDb();
    useTempBlobDir();
    process.env.LLM_PROVIDER = "mock";
    agent = await seedAgent({ id: "agent-loop", name: "Loop Scout", llmProvider: "mock" });
    taskTitles = ["Frame the problem", "Map the landscape"];
    await seedTasks(agent.id, taskTitles);
  });

  it("runHeartbeat: heartbeat row ok with tokens > 0, first task done, memory updated", async () => {
    const outcome: HeartbeatOutcome = await runHeartbeat(agent);
    expect(outcome.ok).toBe(true);
    expect(outcome.status).toBe("ok");
    expect(outcome.taskTitle).toBe(taskTitles[0]);
    expect(outcome.tokensIn).toBeGreaterThan(0);
    expect(outcome.tokensOut).toBeGreaterThan(0);
    expect(outcome.error).toBeNull();

    const rows = await heartbeatRows(agent.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("ok");
    expect(rows[0].tokensIn).toBeGreaterThan(0);
    expect(rows[0].tokensOut).toBeGreaterThan(0);
    expect(rows[0].error).toBeNull();
    expect(rows[0].finishedAt).not.toBeNull();

    const taskRows = await getDb().select().from(tasks).where(eq(tasks.agentId, agent.id));
    const done = taskRows.filter((t) => t.status === "done");
    const pending = taskRows.filter((t) => t.status === "pending");
    expect(done).toHaveLength(1);
    expect(done[0].title).toBe(taskTitles[0]);
    expect(done[0].completedAt).not.toBeNull();
    expect(pending).toHaveLength(1);

    const memory = await readAgentMemory(agent.id);
    expect(memory).not.toBeNull();
    expect(memory?.last_reply).toBeTruthy();
    expect(memory?.history).toHaveLength(1);
    expect(memory?.objective).toContain("Test the heartbeat loop");
  });

  it("second heartbeat picks the next pending task", async () => {
    const outcome = await runHeartbeat(agent);
    expect(outcome.ok).toBe(true);
    expect(outcome.taskTitle).toBe(taskTitles[1]);

    const taskRows = await getDb().select().from(tasks).where(eq(tasks.agentId, agent.id));
    expect(taskRows.every((t) => t.status === "done")).toBe(true);

    const memory = await readAgentMemory(agent.id);
    expect(memory?.history).toHaveLength(2);

    const rows = await heartbeatRows(agent.id);
    expect(rows).toHaveLength(2);
  });

  it("heartbeat with no queued task still runs against the standing objective", async () => {
    const outcome = await runHeartbeat(agent);
    expect(outcome.ok).toBe(true);
    expect(outcome.taskTitle).toBeNull();

    const memory = await readAgentMemory(agent.id);
    expect(memory?.history).toHaveLength(3);
  });

  describe("error path (LLM throwing)", () => {
    let failingAgent: Agent;

    beforeAll(async () => {
      failingAgent = await seedAgent({ id: "agent-fail", name: "Failing Agent", llmProvider: "mock" });
      await seedTasks(failingAgent.id, ["This will fail"]);
    });

    it("records status=error with message and marks the task failed", async () => {
      const throwingLLM: LLMClient = {
        name: "throwing",
        complete: async () => {
          throw new Error("boom: provider down");
        },
      };
      const outcome = await runHeartbeat(failingAgent, { llm: throwingLLM });
      expect(outcome.ok).toBe(false);
      expect(outcome.status).toBe("error");
      expect(outcome.error).toContain("boom: provider down");
      expect(outcome.reply).toBeNull();

      const rows = await heartbeatRows(failingAgent.id);
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe("error");
      expect(rows[0].error).toContain("boom: provider down");
      expect(rows[0].tokensIn).toBe(0);
      expect(rows[0].tokensOut).toBe(0);

      const taskRows = await getDb().select().from(tasks).where(eq(tasks.agentId, failingAgent.id));
      expect(taskRows[0].status).toBe("failed");
      expect(taskRows[0].completedAt).toBeNull();
    });

    it("failed task is not re-picked; next heartbeat runs the standing objective", async () => {
      const outcome = await runHeartbeat(failingAgent);
      expect(outcome.ok).toBe(true);
      expect(outcome.taskTitle).toBeNull();
    });
  });
});
