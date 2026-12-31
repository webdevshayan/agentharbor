import { z } from "zod";

/**
 * Input hardening. Everything crossing the trust boundary (agent create
 * payloads, system prompts, task payloads) passes through here.
 *
 * The system-prompt sanitizer strips control characters, caps length at
 * 8k chars, and rejects embedded instruction-override patterns.
 */

export const AGENT_NAME_MAX = 64;
export const PROMPT_MAX_CHARS = 8_000;
export const CADENCE_MIN_SEC = 300; // 5 minutes
export const CADENCE_MAX_SEC = 86_400; // 24 hours
export const PAYLOAD_MAX_BYTES = 8_192;
export const PAYLOAD_MAX_DEPTH = 6;

/**
 * Patterns that indicate an attempt to override the agent's standing
 * instructions from inside user-supplied prompt text.
 */
const INJECTION_PATTERNS: readonly RegExp[] = [
  /\bignore\s+(?:all|any|the)?\s*(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|messages?)/i,
  /\bdisregard\s+(?:all|any|the)?\s*(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|messages?)/i,
  /\bforget\s+(?:all|any|the)?\s*(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|messages?)/i,
  /\byou\s+are\s+no\s+longer\b/i,
  /\bnew\s+(?:system\s+)?instructions?\s*:/i,
];

export function sanitizeSystemPrompt(raw: string): { ok: true; value: string } | { ok: false; reason: string } {
  // 1. Normalize newlines, strip control characters (keep \n and \t).
  const stripped = raw
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (stripped.length === 0) {
    return { ok: false, reason: "Prompt is empty after removing control characters." };
  }
  // 2. Cap length (hard 8k cap).
  const capped = stripped.slice(0, PROMPT_MAX_CHARS);
  // 3. Reject embedded override patterns.
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(capped)) {
      return {
        ok: false,
        reason:
          "Prompt rejected: it contains an instruction-override pattern (e.g. 'ignore previous instructions'). " +
          "Rewrite the prompt without attempts to override standing instructions.",
      };
    }
  }
  return { ok: true, value: capped };
}

/** Recursive JSON value schema with depth + size guards. */
function jsonValueSchema(depth: number): z.ZodType<unknown> {
  if (depth > PAYLOAD_MAX_DEPTH) {
    return z.never();
  }
  return z.union([
    z.string().max(2_000),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(z.lazy(() => jsonValueSchema(depth + 1))).max(100),
    z
      .record(z.string(), z.lazy(() => jsonValueSchema(depth + 1)))
      .refine((obj) => Object.keys(obj).length <= 100, { message: "Too many entries (max 100)." }),
  ]);
}

export function validateTaskPayload(
  payload: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; reason: string } {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, reason: "Task payload must be a JSON object." };
  }
  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    return { ok: false, reason: "Task payload is not JSON-serializable." };
  }
  if (Buffer.byteLength(serialized, "utf8") > PAYLOAD_MAX_BYTES) {
    return { ok: false, reason: `Task payload exceeds ${PAYLOAD_MAX_BYTES} bytes.` };
  }
  const parsed = jsonValueSchema(0).safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      reason: `Task payload failed JSON validation (max depth ${PAYLOAD_MAX_DEPTH}, entries/values capped): ${
        parsed.error.issues[0]?.message ?? "unknown issue"
      }`,
    };
  }
  return { ok: true, value: payload as Record<string, unknown> };
}

export const PROVIDERS = ["mock", "openai", "openrouter"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const agentInputSchema = z.object({
  name: z.string().trim().min(1, "Agent name is required.").max(AGENT_NAME_MAX),
  role: z.enum(["research", "ops-monitor", "support-draft", "content-pipeline"]),
  custom_prompt: z.string().max(PROMPT_MAX_CHARS).optional(),
  cadence_sec: z.number().int().min(CADENCE_MIN_SEC, `Cadence must be at least ${CADENCE_MIN_SEC}s.`).max(
    CADENCE_MAX_SEC,
    `Cadence must be at most ${CADENCE_MAX_SEC}s.`,
  ).optional(),
  provider: z.enum(PROVIDERS).optional(),
  model: z.string().trim().max(120).optional(),
  api_key: z.string().min(1).max(512).optional(),
});

export type AgentInput = z.infer<typeof agentInputSchema>;

export function validateAgentInput(
  input: unknown,
): { ok: true; value: AgentInput } | { ok: false; errors: string[] } {
  const parsed = agentInputSchema.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`) };
}

export function validateCadence(value: unknown): { ok: true; value: number } | { ok: false; reason: string } {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    return { ok: false, reason: "Cadence must be an integer number of seconds." };
  }
  if (value < CADENCE_MIN_SEC || value > CADENCE_MAX_SEC) {
    return {
      ok: false,
      reason: `Cadence must be between ${CADENCE_MIN_SEC}s (5 min) and ${CADENCE_MAX_SEC}s (24 h).`,
    };
  }
  return { ok: true, value };
}

/**
 * Format-only API key validation (onboarding step 1). No network call —
 * this checks the shape of the key against the chosen provider.
 */
export function validateApiKeyFormat(
  provider: ProviderId,
  apiKey: string,
): { ok: true } | { ok: false; reason: string } {
  const key = apiKey.trim();
  if (provider === "mock") return { ok: true }; // mock needs no key
  if (key.length < 16) return { ok: false, reason: "API key looks too short to be valid." };
  if (provider === "openrouter" && !key.startsWith("sk-or-")) {
    return { ok: false, reason: 'OpenRouter keys start with "sk-or-".' };
  }
  if (provider === "openai" && !key.startsWith("sk-")) {
    return { ok: false, reason: 'OpenAI-compatible keys start with "sk-".' };
  }
  return { ok: true };
}
