import { getAgentById, runHeartbeat } from "@/lib/heartbeat";
import { adminAuthFailure } from "@/lib/admin-auth";
import { checkRateLimit } from "@/lib/ratelimit";
import { logInternalError } from "@/lib/error-log";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/agents/[id]/run — run one heartbeat now ("Run now" button).
 * Rate limited to 5 requests / minute / agent via an in-memory token
 * bucket (per-instance on serverless — see README limitations).
 *
 * LLMNotConfiguredError -> 503 with setup instructions (honest).
 */

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const denied = adminAuthFailure(request);
  if (denied) return denied;
  const { id } = await context.params;

  const limit = checkRateLimit(`run:${id}`);
  if (!limit.allowed) {
    return Response.json(
      {
        error: `Rate limit exceeded for this agent (5 runs per minute). Retry in ${limit.retryAfterSec}s.`,
        retry_after_sec: limit.retryAfterSec,
      },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSec) } },
    );
  }

  try {
    const agent = await getAgentById(id);
    if (!agent) {
      return Response.json({ error: "Agent not found." }, { status: 404 });
    }

    const outcome = await runHeartbeat(agent);
    if (outcome.error && /not configured|APP_ENCRYPTION_KEY/i.test(outcome.error) && !outcome.reply) {
      // Unconfigured LLM / encryption: nothing ran — honest 503.
      // (The heartbeat row still records the attempt for auditability.)
      return Response.json(
        { ok: false, error: outcome.error, heartbeat: outcome },
        { status: 503 },
      );
    }
    return Response.json({ ok: outcome.ok, heartbeat: outcome });
  } catch (err) {
    const name = (err as { name?: string })?.name;
    const message = err instanceof Error ? err.message : String(err);
    if (name === "LLMNotConfiguredError") {
      return Response.json({ ok: false, error: message }, { status: 503 });
    }
    const errorId = logInternalError(`POST /api/agents/${id}/run`, err);
    return Response.json({ ok: false, error: "Run failed.", error_id: errorId }, { status: 500 });
  }
}
