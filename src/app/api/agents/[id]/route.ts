import { adminAuthFailure } from "@/lib/admin-auth";
import { getAgentDetail } from "@/lib/queries";
import { listMemoryKeys } from "@/lib/memory";
import { logInternalError } from "@/lib/error-log";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/agents/[id]?workspace=<id|name> — scoped agent detail:
 * config, last 20 heartbeats, task queue, spend totals, memory keys.
 */

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const denied = adminAuthFailure(request as Request);
  if (denied) return denied;
  const { id } = await context.params;
  try {
    const detail = await getAgentDetail(id);
    if (!detail) {
      return Response.json({ error: "Agent not found." }, { status: 404 });
    }
    const memoryKeys = await listMemoryKeys(id);
    return Response.json({
      agent: {
        id: detail.agent.id,
        workspaceId: detail.agent.workspaceId,
        name: detail.agent.name,
        status: detail.agent.status,
        cadenceSec: detail.agent.cadenceSec,
        provider: detail.agent.llmProvider,
        model: detail.agent.model,
        systemPrompt: detail.agent.systemPrompt,
        createdAt: detail.agent.createdAt,
      },
      heartbeats: detail.heartbeats,
      tasks: detail.tasks,
      spend: detail.spend,
      memory: detail.memory,
      memory_keys: memoryKeys.map((k) => ({ key: k.key, updatedAt: k.updatedAt })),
    });
  } catch (err) {
    const errorId = logInternalError("GET /api/agents/[id]", err);
    return Response.json({ error: "Could not load agent.", error_id: errorId }, { status: 500 });
  }
}
