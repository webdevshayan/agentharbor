"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ROLE_LIST, type RoleId } from "@/lib/roles";
import { CADENCE_MAX_SEC, CADENCE_MIN_SEC, validateApiKeyFormat, type ProviderId } from "@/lib/validate";

/**
 * 3-step onboarding wizard (client island):
 *  1. provider + API key (format check only — no network call)
 *  2. role picker (4 built-in templates with default skill packs) + optional bounded custom prompt
 *  3. cadence slider + name -> POST /api/agents -> redirect to the agent page
 */

const CADENCE_MIN = CADENCE_MIN_SEC;
const CADENCE_MAX = CADENCE_MAX_SEC;

function sliderToCadence(slider: number): number {
  // Log-scale 300s .. 86400s, snapped to human-friendly steps.
  const t = slider / 100;
  const raw = Math.round(Math.exp(Math.log(CADENCE_MIN) * (1 - t) + Math.log(CADENCE_MAX) * t));
  const steps = [300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];
  return steps.reduce((best, s) => (Math.abs(s - raw) < Math.abs(best - raw) ? s : best), steps[0]);
}

function formatCadence(sec: number): string {
  if (sec < 3600) return `every ${Math.round(sec / 60)} min`;
  if (sec < 86400) return `every ${Math.round(sec / 3600)} h`;
  return "every 24 h";
}

const PROVIDERS: { id: ProviderId; label: string; hint: string }[] = [
  { id: "openai", label: "OpenAI-compatible", hint: "OpenAI or any compatible gateway (OPENAI_BASE_URL)" },
  { id: "openrouter", label: "OpenRouter", hint: "sk-or-… key, routes to many models" },
  { id: "mock", label: "Mock (offline)", hint: "deterministic, no network — for dev and CI" },
];

export function OnboardingWizard() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [provider, setProvider] = useState<ProviderId>("openai");
  const [apiKey, setApiKey] = useState("");
  const [roleId, setRoleId] = useState<RoleId>("research");
  const [customPrompt, setCustomPrompt] = useState("");
  const [agentName, setAgentName] = useState("");
  const [slider, setSlider] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const role = useMemo(() => ROLE_LIST.find((r) => r.id === roleId) ?? ROLE_LIST[0], [roleId]);
  const cadenceSec = sliderToCadence(slider);

  const keyFormat = provider === "mock" ? { ok: true as const } : validateApiKeyFormat(provider, apiKey);
  const canSubmitStep1 = provider === "mock" ? true : apiKey.trim().length > 0 && keyFormat.ok;
  const suggestedName = `${role.label}`;

  async function createAgent() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: agentName.trim() || suggestedName,
          role: role.id,
          provider,
          api_key: provider === "mock" || !apiKey.trim() ? undefined : apiKey.trim(),
          custom_prompt: customPrompt.trim() ? customPrompt.trim() : undefined,
          cadence_sec: cadenceSec,
        }),
      });
      const data = (await res.json()) as { agent?: { id: string }; error?: string; details?: string[] };
      if (!res.ok || !data.agent) {
        setError(data.details?.join("; ") ?? data.error ?? "Could not create agent.");
        return;
      }
      router.push(`/agents/${data.agent.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create agent.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card p-6">
      <div className="flex items-center gap-6">
        {(["KEY", "ROLE", "CADENCE"] as const).map((label, i) => (
          <span key={label} className={`micro ${step === i + 1 ? "text-accent-ink" : ""}`}>
            STEP {i + 1} · {label}
          </span>
        ))}
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border border-err/40 bg-err-soft px-3 py-2 text-sm text-err">{error}</p>
      ) : null}

      {step === 1 ? (
        <div className="mt-6 space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            {PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setProvider(p.id)}
                className={`rounded-2xl border p-4 text-left transition-colors ${
                  provider === p.id ? "border-accent bg-accent-soft" : "border-line bg-field hover:border-ink-faint"
                }`}
              >
                <p className="text-sm font-medium text-ink">{p.label}</p>
                <p className="mt-1 text-xs text-ink-soft">{p.hint}</p>
              </button>
            ))}
          </div>
          {provider !== "mock" ? (
            <div>
              <label htmlFor="api-key" className="micro">
                API KEY · STORED ENCRYPTED, NEVER RETURNED
              </label>
              <input
                id="api-key"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={provider === "openrouter" ? "sk-or-…" : "sk-…"}
                className="input mt-2"
              />
              {apiKey.trim() && !keyFormat.ok ? (
                <p className="mt-2 text-xs text-err">{keyFormat.reason}</p>
              ) : (
                <p className="mt-2 text-xs text-ink-faint">
                  Format checked locally only — no network call is made until you create the agent.
                </p>
              )}
            </div>
          ) : (
            <p className="rounded-xl border border-line bg-field px-3 py-2 text-xs text-ink-soft">
              Mock provider runs fully offline with deterministic output. Heartbeats are recorded with
              real structure but no LLM tokens are spent.
            </p>
          )}
          <div className="flex justify-end">
            <button type="button" className="btn btn-accent" disabled={!canSubmitStep1} onClick={() => setStep(2)}>
              Next: choose a role
            </button>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="mt-6 space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {ROLE_LIST.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRoleId(r.id)}
                className={`rounded-2xl border p-4 text-left transition-colors ${
                  roleId === r.id ? "border-accent bg-accent-soft" : "border-line bg-field hover:border-ink-faint"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium text-ink">{r.label}</p>
                  <span className="micro text-[10px]">{r.skillPack.length} TASKS</span>
                </div>
                <p className="mt-1 text-xs text-ink-soft">{r.tagline}</p>
                <p className="micro mt-3 text-[10px]">
                  DEFAULT CADENCE {formatCadence(r.cadenceSec)} · {r.provider}
                </p>
                <ul className="mt-2 space-y-0.5">
                  {r.skillPack.slice(0, 3).map((t) => (
                    <li key={t.title} className="text-xs text-ink-faint">
                      — {t.title}
                    </li>
                  ))}
                  {r.skillPack.length > 3 ? (
                    <li className="text-xs text-ink-faint">— …and {r.skillPack.length - 3} more</li>
                  ) : null}
                </ul>
              </button>
            ))}
          </div>
          <div>
            <label htmlFor="custom-prompt" className="micro">
              CUSTOM STANDING INSTRUCTIONS · OPTIONAL · CAPPED AT 8K CHARS
            </label>
            <textarea
              id="custom-prompt"
              value={customPrompt}
              onChange={(e) => setCustomPrompt(e.target.value)}
              rows={3}
              placeholder="e.g. Focus on the EU market; keep briefings under 150 words."
              className="input mt-2"
            />
            <p className="mt-2 text-xs text-ink-faint">
              Control characters are stripped and instruction-override patterns are rejected.
            </p>
          </div>
          <div className="flex justify-between">
            <button type="button" className="btn" onClick={() => setStep(1)}>
              Back
            </button>
            <button type="button" className="btn btn-accent" onClick={() => setStep(3)}>
              Next: cadence
            </button>
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="mt-6 space-y-6">
          <div>
            <label htmlFor="agent-name" className="micro">
              AGENT NAME
            </label>
            <input
              id="agent-name"
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              placeholder={suggestedName}
              className="input mt-2"
              maxLength={64}
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="cadence" className="micro">
                HEARTBEAT CADENCE
              </label>
              <span className="display text-xl text-ink">{formatCadence(cadenceSec)}</span>
            </div>
            <input
              id="cadence"
              type="range"
              min={0}
              max={100}
              step={1}
              value={slider}
              onChange={(e) => setSlider(Number(e.target.value))}
              className="mt-3 w-full"
            />
            <div className="mt-1 flex justify-between">
              <span className="micro text-[10px]">5 MIN</span>
              <span className="micro text-[10px]">24 H</span>
            </div>
            <p className="mt-2 text-xs text-ink-faint">
              The cron loop checks every agent on each run; shorter cadences mean more cycles (and
              more tokens). Note: Vercel Hobby invokes crons at most once per day — see README.
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-field p-4">
            <p className="micro">SUMMARY</p>
            <ul className="mt-2 space-y-1 text-sm text-ink-soft">
              <li>
                <span className="text-ink">{agentName.trim() || suggestedName}</span> · {role.label} ·{" "}
                {provider === "mock" ? "mock (offline)" : provider}
              </li>
              <li>
                {role.skillPack.length} skill-pack tasks seeded · heartbeat {formatCadence(cadenceSec)}
              </li>
              <li>
                {provider !== "mock" && apiKey.trim()
                  ? "API key will be encrypted with APP_ENCRYPTION_KEY before storage."
                  : provider === "mock"
                    ? "No key needed."
                    : "No stored key: the environment provider key will be used."}
              </li>
            </ul>
          </div>
          <div className="flex justify-between">
            <button type="button" className="btn" onClick={() => setStep(2)}>
              Back
            </button>
            <button type="button" className="btn btn-accent" disabled={submitting} onClick={createAgent}>
              {submitting ? "Creating…" : "Create agent"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
