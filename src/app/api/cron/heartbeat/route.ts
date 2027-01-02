import { dueAgents } from "@/lib/scheduler";
import { resolveAgentLLM, runHeartbeat, type HeartbeatOutcome } from "@/lib/heartbeat";
import { isEnvLLMConfigured, notConfiguredMessage, type LLMNotConfiguredError } from "@/lib/llm";
import { logInternalError } from "@/lib/error-log";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Cron heartbeat loop (Vercel cron hits this every 5 minutes per
 * vercel.json, with Authorization: Bearer $CRON_SECRET).
 *
 * Honest degradation:
 *  - CRON_SECRET unset  -> 503 (loop disabled, with setup instructions)
 *  - wrong/missing auth -> 401
 *  - no LLM available   -> 503 (no fake runs, no error-row spam)
 */

function json(body: unknown, status: number): Response {
  return Response.json(body, { status });
}

async function handler(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return json(
      {
        error: "Heartbeat cron is not configured: CRON_SECRET is unset.",
        hint: "Set CRON_SECRET (e.g. `openssl rand -hex 32`) in your environment. Vercel cron sends it as 'Authorization: Bearer <CRON_SECRET>'.",
      },
      503,
    );
  }

  const auth = request.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${secret}`) {
    return json({ error: "Unauthorized: missing or invalid bearer token." }, 401);
  }

  try {
    const due = await dueAgents(new Date());
    if (due.length === 0) {
      return json({ ran: 0, due: 0, message: "No agents due.", ran_at: new Date().toISOString() }, 200);
    }

    // If neither the environment nor any due agent provides an LLM,
    // say so honestly instead of writing error rows every 5 minutes.
    if (!isEnvLLMConfigured()) {
      let anyAgentRunnable = false;
      for (const agent of due) {
        try {
          // resolveAgentLLM throws LLMNotConfiguredError when this
          // specific agent cannot reach a provider.
          await resolveAgentLLM(agent);
          anyAgentRunnable = true;
          break;
        } catch {
          // agent not runnable on its own — keep checking
        }
      }
      if (!anyAgentRunnable) {
        return json(
          {
            error: `No LLM available for ${due.length} due agent(s). ${notConfiguredMessage()}`,
            due: due.length,
          },
          503,
        );
      }
    }

    const results: Array<HeartbeatOutcome | Record<string, unknown>> = [];
    let ran = 0;
    for (const agent of due) {
      try {
        const outcome = await runHeartbeat(agent);
        ran += 1;
        console.log(
          `[heartbeat] agent=${agent.name} id=${agent.id} status=${outcome.status} task=${outcome.taskTitle ?? "-"} tokens_in=${outcome.tokensIn} tokens_out=${outcome.tokensOut} duration_ms=${outcome.durationMs}${outcome.error ? ` error="${outcome.error}"` : ""}`,
        );
        results.push(outcome);
      } catch (err) {
        if ((err as LLMNotConfiguredError)?.name === "LLMNotConfiguredError") {
          console.warn(`[heartbeat] skipped agent=${agent.name} id=${agent.id}: ${(err as Error).message}`);
          results.push({
            agentId: agent.id,
            agentName: agent.name,
            ok: false,
            skipped: true,
            error: (err as Error).message,
          });
          continue;
        }
        throw err;
      }
    }

    return json({ ran, due: due.length, results, ran_at: new Date().toISOString() }, 200);
  } catch (err) {
    const errorId = logInternalError("GET|POST /api/cron/heartbeat", err);
    return json({ error: "Heartbeat loop failed.", error_id: errorId }, 500);
  }
}

export async function GET(request: Request): Promise<Response> {
  return handler(request);
}

export async function POST(request: Request): Promise<Response> {
  return handler(request);
}
