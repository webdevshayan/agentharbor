import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { agents, heartbeats, tasks, type Agent } from "@/db/schema";
import {
  createOpenAICompatibleLLM,
  getEnvLLM,
  getMockLLM,
  LLMNotConfiguredError,
  type ChatMessage,
  type LLMClient,
  type LLMResult,
} from "./llm";
import { readAgentMemory, writeAgentMemory, type AgentMemory, type StoredAgentMemory } from "./memory";
import { getStoredAgentApiKey } from "./agent-secrets";

/**
 * Heartbeat engine: one agent cycle = pick next pending task (or the
 * standing objective), assemble system prompt + memory context, call
 * the LLM, persist the new memory, and record a heartbeat row with
 * token usage. Task outcome is marked done/failed. Per-heartbeat budget
 * is enforced by the LLM client's 30s abort timeout.
 */

export const HEARTBEAT_BUDGET_MS = 30_000;

export type HeartbeatStatus = "ok" | "error";

export interface HeartbeatOutcome {
  agentId: string;
  agentName: string;
  heartbeatId: string;
  ok: boolean;
  status: HeartbeatStatus;
  taskTitle: string | null;
  reply: string | null;
  tokensIn: number;
  tokensOut: number;
  error: string | null;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
}

/** Resolve the LLM client for a specific agent (stored key first, env fallback). */
export async function resolveAgentLLM(agent: Agent): Promise<LLMClient> {
  const provider = agent.llmProvider;

  if (provider === "mock") return getMockLLM();

  if (provider === "openai" || provider === "openrouter") {
    let apiKey: string | null = null;
    let keySource = "stored key";
    try {
      apiKey = await getStoredAgentApiKey(agent.id);
    } catch (err) {
      // Honest failure: without APP_ENCRYPTION_KEY we cannot decrypt the
      // stored key. Surface the setup instructions instead of crashing.
      if (err instanceof Error) throw new LLMNotConfiguredError(err.message);
      throw err;
    }
    if (!apiKey) {
      const envKey =
        provider === "openrouter"
          ? process.env.OPENROUTER_API_KEY?.trim()
          : process.env.OPENAI_API_KEY?.trim();
      if (!envKey) {
        throw new LLMNotConfiguredError(
          provider === "openrouter"
            ? "No stored API key for this agent and OPENROUTER_API_KEY is not set. Re-run onboarding to store a key, or set OPENROUTER_API_KEY."
            : "No stored API key for this agent and OPENAI_API_KEY is not set. Re-run onboarding to store a key, or set OPENAI_API_KEY.",
        );
      }
      apiKey = envKey;
      keySource = "env key";
    }
    const baseUrl =
      provider === "openrouter"
        ? "https://openrouter.ai/api/v1"
        : process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1";
    const model =
      agent.model?.trim() ||
      (provider === "openrouter" ? "openai/gpt-4o-mini" : "gpt-4o-mini");
    const client = createOpenAICompatibleLLM({ name: `${provider} (${keySource})`, baseUrl, apiKey, model });
    return client;
  }

  // Unknown provider stored on the agent: degrade honestly.
  throw new LLMNotConfiguredError(
    `Agent provider "${provider}" is not supported. Valid providers: mock, openai, openrouter.`,
  );
}

function extractObjective(systemPrompt: string): string {
  const match = systemPrompt.match(/Objective:\s*(.+)/i);
  if (match) return match[1].trim().slice(0, 300);
  return systemPrompt.split("\n")[0].trim().slice(0, 300);
}

function buildMemoryContext(memory: StoredAgentMemory | null): string {
  if (!memory) return "No stored memory yet — this is your first cycle.";
  const trimmed = { ...memory, history: memory.history.slice(0, 10) };
  const json = JSON.stringify(trimmed, null, 2);
  return json.length > 4_000 ? `${json.slice(0, 4_000)}\n…(truncated)` : json;
}

function buildTaskBlock(task: { title: string; payloadJson: string } | null): string {
  if (!task) {
    return (
      "## Queued task\n" +
      "No queued task. Pursue your standing objective and produce one concrete, useful " +
      "increment this cycle."
    );
  }
  let payloadPretty = task.payloadJson;
  try {
    payloadPretty = JSON.stringify(JSON.parse(task.payloadJson), null, 2);
  } catch {
    // keep raw string
  }
  return `## Queued task\nTitle: ${task.title}\nPayload:\n${payloadPretty}`;
}

export function buildCycleMessages(agent: Agent, memory: StoredAgentMemory | null, task: { title: string; payloadJson: string } | null): ChatMessage[] {
  return [
    { role: "system", content: agent.systemPrompt },
    {
      role: "user",
      content: [
        "You are executing exactly one heartbeat cycle.",
        "",
        "## Memory state (from previous cycles)",
        buildMemoryContext(memory),
        "",
        buildTaskBlock(task),
        "",
        "Reply with: (1) what you did this cycle, (2) the key output or finding,",
        "(3) a one-line note for the next cycle.",
      ].join("\n"),
    },
  ];
}

async function pickNextPendingTask(agentId: string) {
  const db = getDb();
  const rows = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.agentId, agentId), eq(tasks.status, "pending")))
    .orderBy(asc(tasks.createdAt), asc(tasks.id))
    .limit(1);
  return rows[0] ?? null;
}

export async function runHeartbeat(
  agent: Agent,
  options?: { llm?: LLMClient; now?: Date },
): Promise<HeartbeatOutcome> {
  const db = getDb();
  const startedAt = options?.now ?? new Date();
  const heartbeatId = randomUUID();

  const finalize = async (
    status: HeartbeatStatus,
    llm: LLMResult | null,
    taskTitle: string | null,
    error: string | null,
  ): Promise<HeartbeatOutcome> => {
    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();
    await db.insert(heartbeats).values({
      id: heartbeatId,
      agentId: agent.id,
      startedAt,
      finishedAt,
      status,
      tokensIn: llm?.usage.tokens_in ?? 0,
      tokensOut: llm?.usage.tokens_out ?? 0,
      error,
      createdAt: startedAt,
    });
    return {
      agentId: agent.id,
      agentName: agent.name,
      heartbeatId,
      ok: status === "ok",
      status,
      taskTitle,
      reply: llm?.text ?? null,
      tokensIn: llm?.usage.tokens_in ?? 0,
      tokensOut: llm?.usage.tokens_out ?? 0,
      error,
      durationMs,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
    };
  };

  // Resolve LLM before touching state so unconfigured agents fail fast
  // and honestly (callers turn LLMNotConfiguredError into 503s).
  const llm = options?.llm ?? (await resolveAgentLLM(agent));

  const memory = await readAgentMemory(agent.id);
  const task = await pickNextPendingTask(agent.id);

  try {
    const messages = buildCycleMessages(agent, memory, task);
    const result = await llm.complete(messages);

    const nextMemory: AgentMemory = {
      objective: memory?.objective ?? extractObjective(agent.systemPrompt),
      last_reply: result.text,
      history: [
        { at: new Date().toISOString(), task: task?.title ?? null, summary: result.text.slice(0, 280) },
        ...(memory?.history ?? []),
      ].slice(0, 50),
      notes: memory?.notes ?? [],
      updated_at: new Date().toISOString(),
    };
    await writeAgentMemory(agent.id, nextMemory);

    if (task) {
      await db
        .update(tasks)
        .set({ status: "done", completedAt: new Date() })
        .where(eq(tasks.id, task.id));
    }

    return await finalize("ok", result, task?.title ?? null, null);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (task) {
      await db.update(tasks).set({ status: "failed" }).where(eq(tasks.id, task.id));
    }
    return await finalize("error", null, task?.title ?? null, message.slice(0, 1000));
  }
}

/** Small helper for detail pages. */
export async function getAgentById(id: string): Promise<Agent | null> {
  const db = getDb();
  const rows = await db.select().from(agents).where(eq(agents.id, id)).limit(1);
  return rows[0] ?? null;
}
