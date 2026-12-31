import { randomUUID } from "node:crypto";

/**
 * LLM client layer. One interface, three implementations:
 *  - mock:        deterministic, zero-network (LLM_PROVIDER=mock; used by tests/CI/dev)
 *  - openai:      OpenAI-compatible chat completions over fetch
 *                 (OPENAI_BASE_URL overrides https://api.openai.com/v1)
 *  - openrouter:  same wire protocol, OPENROUTER_API_KEY as the key
 *
 * Every call carries a hard 30s AbortController budget. Unset env vars
 * degrade honestly: an LLMNotConfiguredError with setup instructions —
 * never a crash, never fake data.
 */

export const LLM_TIMEOUT_MS = 30_000;

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface LLMUsage {
  tokens_in: number;
  tokens_out: number;
}

export interface LLMResult {
  text: string;
  usage: LLMUsage;
}

export interface LLMClient {
  readonly name: string;
  complete(messages: readonly ChatMessage[], options?: { signal?: AbortSignal }): Promise<LLMResult>;
}

export class LLMNotConfiguredError extends Error {
  constructor(message?: string) {
    super(message ?? notConfiguredMessage());
    this.name = "LLMNotConfiguredError";
  }
}

export function notConfiguredMessage(): string {
  return (
    "LLM provider not configured. Either set LLM_PROVIDER=mock (offline deterministic mode for " +
    "dev/CI), or provide OPENAI_API_KEY (https://api.openai.com) or OPENROUTER_API_KEY " +
    "(https://openrouter.ai). Agents onboarded with a stored API key also work."
  );
}

function hash32(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** Deterministic offline LLM. Same input -> same output, always. */
export function getMockLLM(): LLMClient {
  return {
    name: "mock",
    async complete(messages) {
      const input = messages.map((m) => `${m.role}:${m.content}`).join("\n");
      const digest = hash32(input);
      const text =
        `[mock ${digest}] Cycle complete. Reviewed ${input.length} chars of context ` +
        `and produced a deterministic update. No network calls were made (LLM_PROVIDER=mock).`;
      return {
        text,
        usage: {
          tokens_in: estimateTokens(input),
          tokens_out: estimateTokens(text),
        },
      };
    },
  };
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

function extractChoice(data: unknown): string {
  const choices = (data as { choices?: Array<{ message?: { content?: unknown } }> })?.choices;
  const content = choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    // Some gateways return content parts.
    return content
      .map((p) => (typeof p === "string" ? p : (p as { text?: string })?.text ?? ""))
      .join("");
  }
  return "";
}

function extractUsage(data: unknown): LLMUsage | null {
  const usage = (data as { usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } })?.usage;
  if (!usage || typeof usage !== "object") return null;
  const tokens_in = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : null;
  const tokens_out = typeof usage.completion_tokens === "number" ? usage.completion_tokens : null;
  if (tokens_in === null && tokens_out === null) return null;
  return { tokens_in: tokens_in ?? 0, tokens_out: tokens_out ?? 0 };
}

export function createOpenAICompatibleLLM(config: {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
}): LLMClient {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const timeoutMs = config.timeoutMs ?? LLM_TIMEOUT_MS;
  return {
    name: config.name,
    async complete(messages, options) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error(`LLM request timed out after ${timeoutMs / 1000}s`)), timeoutMs);
      const onExternalAbort = () => controller.abort(options?.signal?.reason);
      options?.signal?.addEventListener("abort", onExternalAbort, { once: true });
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages: messages.map((m) => ({ role: m.role, content: m.content })),
            temperature: 0.4,
            max_tokens: 800,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          let detail = "";
          try {
            detail = (await res.text()).slice(0, 300);
          } catch {
            // body unreadable — status code carries the honest signal
          }
          throw new Error(`LLM request failed: HTTP ${res.status}${detail ? ` — ${detail}` : ""}`);
        }
        const data: unknown = await res.json();
        const text = extractChoice(data);
        const promptChars = messages.reduce((n, m) => n + m.content.length, 0);
        const usage =
          extractUsage(data) ??
          {
            tokens_in: Math.max(1, Math.ceil(promptChars / 4)),
            tokens_out: estimateTokens(text),
          };
        return { text, usage: { tokens_in: Math.max(usage.tokens_in, 1), tokens_out: Math.max(usage.tokens_out, 1) } };
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          throw new Error(`LLM request aborted: ${err.message || "timeout"}`);
        }
        throw err;
      } finally {
        clearTimeout(timer);
        options?.signal?.removeEventListener("abort", onExternalAbort);
      }
    },
  };
}

function isOpenRouterBaseUrl(baseUrl: string | undefined): boolean {
  return !!baseUrl && /openrouter\.ai/i.test(baseUrl);
}

export function getEnvLLM(): LLMClient {
  const provider = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase();
  const openAiBase = process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1";

  if (provider === "mock") return getMockLLM();

  if (provider === "openrouter") {
    const key = process.env.OPENROUTER_API_KEY?.trim();
    if (!key) {
      throw new LLMNotConfiguredError(
        "LLM_PROVIDER=openrouter but OPENROUTER_API_KEY is not set. Get a key at https://openrouter.ai/keys and add it to your environment.",
      );
    }
    return createOpenAICompatibleLLM({
      name: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: key,
      model: process.env.OPENAI_MODEL?.trim() || "openai/gpt-4o-mini",
    });
  }

  // provider "openai" or unset: use OPENAI_API_KEY, falling back to
  // OPENROUTER_API_KEY when the base URL itself is OpenRouter.
  if (provider && provider !== "openai") {
    throw new LLMNotConfiguredError(
      `LLM_PROVIDER="${provider}" is not supported. Use "mock", "openai", or "openrouter".`,
    );
  }
  const key = isOpenRouterBaseUrl(openAiBase)
    ? process.env.OPENROUTER_API_KEY?.trim()
    : process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new LLMNotConfiguredError();
  return createOpenAICompatibleLLM({
    name: isOpenRouterBaseUrl(openAiBase) ? "openrouter" : "openai",
    baseUrl: openAiBase,
    apiKey: key,
    model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
  });
}

/** Honest env-level check used for "not configured" UI states and cron gating. */
export function isEnvLLMConfigured(): boolean {
  const provider = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase();
  if (provider === "mock") return true;
  const openAiBase = process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1";
  if (provider === "openrouter") return !!process.env.OPENROUTER_API_KEY?.trim();
  if (provider === "openai") {
    return isOpenRouterBaseUrl(openAiBase)
      ? !!process.env.OPENROUTER_API_KEY?.trim()
      : !!process.env.OPENAI_API_KEY?.trim();
  }
  if (provider) return false;
  return !!process.env.OPENAI_API_KEY?.trim() || !!process.env.OPENROUTER_API_KEY?.trim();
}

export function randomId(): string {
  return randomUUID();
}
