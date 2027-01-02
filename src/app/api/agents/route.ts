import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { agents, tasks } from "@/db/schema";
import { getOrCreateDefaultWorkspace, listAgentsWithState, resolveWorkspace } from "@/lib/queries";
import { sanitizeSystemPrompt, validateAgentInput, validateApiKeyFormat, validateTaskPayload, type ProviderId } from "@/lib/validate";
import { storeAgentApiKey } from "@/lib/agent-secrets";
import { getRole, type RoleDef } from "@/lib/roles";
import { adminAuthFailure } from "@/lib/admin-auth";
import { isEnvLLMConfigured } from "@/lib/llm";
import { logInternalError } from "@/lib/error-log";
import { EncryptionKeyMissingError } from "@/lib/crypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET  /api/agents?workspace=<id|name>  — workspace-scoped agent list
 * POST /api/agents                      — create agent + seed role skill pack
 *
 * Create body: { name, role, api_key?, provider?, model?, custom_prompt?, cadence_sec? }
 * The API key is encrypted at rest (AES-256-GCM) and NEVER returned.
 */

function json(body: unknown, status: number): Response {
  return Response.json(body, { status });
}

export async function GET(request: Request): Promise<Response> {
  const denied = adminAuthFailure(request);
  if (denied) return denied;
  try {
    const url = new URL(request.url);
    const workspaceParam = url.searchParams.get("workspace");
    const workspace = await resolveWorkspace(workspaceParam);
    const rows = await listAgentsWithState(workspace?.id);
    return json({ workspace: { id: workspace?.id, name: workspace?.name }, agents: rows }, 200);
  } catch (err) {
    const errorId = logInternalError("GET /api/agents", err);
    return json({ error: "Could not list agents.", error_id: errorId }, 500);
  }
}

/** Seed the role's declarative skill pack as pending task rows. */
async function seedSkillPack(agentId: string, role: RoleDef): Promise<number> {
  const db = getDb();
  const base = Date.now();
  const rows = role.skillPack.map((task, i) => {
    const payloadCheck = validateTaskPayload(task.payload);
    return {
      id: randomUUID(),
      agentId,
      title: task.title,
      // role packs are authored in-repo; fall back to "{}" if malformed
      payloadJson: payloadCheck.ok ? JSON.stringify(payloadCheck.value) : "{}",
      status: "pending",
      createdAt: new Date(base + i), // preserve declared order
    };
  });
  if (rows.length === 0) return 0;
  await db.insert(tasks).values(rows);
  return rows.length;
}

export async function POST(request: Request): Promise<Response> {
  const denied = adminAuthFailure(request);
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  const parsed = validateAgentInput(body);
  if (!parsed.ok) {
    return json({ error: "Validation failed.", details: parsed.errors }, 400);
  }
  const input = parsed.value;
  const role = getRole(input.role);
  if (!role) {
    return json({ error: `Unknown role "${input.role}".` }, 400);
  }

  const provider: ProviderId = input.provider ?? role.provider;
  const cadenceSec = input.cadence_sec ?? role.cadenceSec;

  // Prompt hardening for custom standing instructions.
  let customBlock = "";
  if (input.custom_prompt && input.custom_prompt.trim().length > 0) {
    const sanitized = sanitizeSystemPrompt(input.custom_prompt);
    if (!sanitized.ok) {
      return json({ error: sanitized.reason }, 400);
    }
    customBlock = `\n\nOperator instructions (bounded):\n${sanitized.value}`;
  }

  // API key format check (format only, no network call).
  if (input.api_key) {
    const keyCheck = validateApiKeyFormat(provider, input.api_key);
    if (!keyCheck.ok) {
      return json({ error: keyCheck.reason }, 400);
    }
  }

  try {
    const workspace = await getOrCreateDefaultWorkspace();
    const agentId = randomUUID();

    // Compose the standing system prompt: role template + bounded custom prompt.
    const systemPrompt = `${role.systemPrompt}${customBlock}`;

    await getDb().insert(agents).values({
      id: agentId,
      workspaceId: workspace.id,
      name: input.name,
      systemPrompt,
      cadenceSec,
      status: "active",
      llmProvider: provider,
      model: input.model?.trim() || role.model,
      createdAt: new Date(),
    });

    // Store the API key encrypted at rest. Requires APP_ENCRYPTION_KEY.
    let warning: string | undefined;
    if (input.api_key) {
      try {
        await storeAgentApiKey(agentId, input.api_key.trim());
      } catch (err) {
        await getDb().delete(agents).where(eq(agents.id, agentId));
        if (err instanceof EncryptionKeyMissingError) {
          // Honest setup error: fixed text, no internals leaked.
          return json({ error: err.message }, 503);
        }
        const errorId = logInternalError("POST /api/agents", err);
        return json({ error: "Could not store API key securely.", error_id: errorId }, 503);
      }
    } else if (provider !== "mock" && !isEnvLLMConfigured()) {
      warning =
        "No API key provided and no provider key in the environment. Heartbeats will fail with a " +
        "'not configured' error until a key is stored (re-run onboarding) or OPENAI_API_KEY/OPENROUTER_API_KEY is set.";
    }

    const seeded = await seedSkillPack(agentId, role);

    return json(
      {
        agent: {
          id: agentId,
          name: input.name,
          role: role.id,
          provider,
          model: input.model?.trim() || role.model,
          cadenceSec,
          status: "active",
          // api_key is intentionally absent: never echoed back.
        },
        skill_pack_seeded: seeded,
        ...(warning ? { warning } : {}),
      },
      201,
    );
  } catch (err) {
    const errorId = logInternalError("POST /api/agents", err);
    return json({ error: "Could not create agent.", error_id: errorId }, 500);
  }
}
