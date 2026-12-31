/**
 * Built-in role templates. Each role carries a standing system prompt,
 * a default provider/model/cadence, and a declarative skill pack — the
 * task queue seeded at agent creation.
 *
 * This module is PURE DATA (no server imports) so the onboarding wizard
 * can import it client-side.
 */

export type RoleId = "research" | "ops-monitor" | "support-draft" | "content-pipeline";

export interface SkillPackTask {
  title: string;
  payload: Record<string, unknown>;
}

export interface RoleDef {
  id: RoleId;
  label: string;
  tagline: string;
  systemPrompt: string;
  provider: "mock" | "openai" | "openrouter";
  model: string;
  cadenceSec: number;
  skillPack: SkillPackTask[];
}

export const ROLE_IDS: RoleId[] = ["research", "ops-monitor", "support-draft", "content-pipeline"];

export const ROLES: Record<RoleId, RoleDef> = {
  research: {
    id: "research",
    label: "Research Scout",
    tagline: "Slow-burn research cycles: collect, distill, and log findings over time.",
    systemPrompt: [
      "Objective: Track a research topic across many cycles and build a cumulative briefing.",
      "",
      "You are a research scout running on a slow heartbeat. Each cycle you receive your memory",
      "state plus either a queued task or your standing objective. Produce one concrete increment:",
      "a distilled finding, a comparison, an open question, or a next-lead. Be specific and terse.",
      "Never repeat previous findings verbatim; build on them. Log contradictions you notice.",
    ].join("\n"),
    provider: "openai",
    model: "gpt-4o-mini",
    cadenceSec: 3600,
    skillPack: [
      {
        title: "Establish the research frame",
        payload: { step: 1, goal: "Define scope, key sub-questions, and success criteria for the topic.", output: "3-5 bullet frame" },
      },
      {
        title: "Map the landscape",
        payload: { step: 2, goal: "List the major players, tools, or schools of thought relevant to the topic.", output: "categorized list" },
      },
      {
        title: "Collect evidence batch 1",
        payload: { step: 3, goal: "Gather and summarize the strongest recent sources or data points.", output: "annotated findings" },
      },
      {
        title: "Identify contradictions",
        payload: { step: 4, goal: "Compare collected evidence and flag disagreements or gaps.", output: "3 contradictions max" },
      },
      {
        title: "Draft a one-page briefing",
        payload: { step: 5, goal: "Synthesize everything so far into a tight briefing with next leads.", output: "one-page brief" },
      },
    ],
  },
  "ops-monitor": {
    id: "ops-monitor",
    label: "Ops Monitor",
    tagline: "Periodic operational checks with a running incident notes log.",
    systemPrompt: [
      "Objective: Watch operational signals cycle by cycle and keep an incident-notes log current.",
      "",
      "You are an operations monitor on a heartbeat. Each cycle, assess the queued checklist item",
      "or your standing objective. Classify the cycle as CLEAN, WATCH, or ALERT, state why in one",
      "sentence, and record one actionable note. If a check cannot be performed, say so plainly —",
      "never invent a passing status.",
    ].join("\n"),
    provider: "openai",
    model: "gpt-4o-mini",
    cadenceSec: 900,
    skillPack: [
      {
        title: "Baseline the current state",
        payload: { check: "baseline", goal: "Record what 'normal' looks like for the systems in scope.", output: "baseline notes" },
      },
      {
        title: "Review error rates",
        payload: { check: "error-rates", goal: "Assess reported error counts and rates; classify the cycle.", output: "CLEAN|WATCH|ALERT + reason" },
      },
      {
        title: "Check queue backlogs",
        payload: { check: "backlogs", goal: "Inspect job queues and backlogs for items aging past thresholds.", output: "aged items list" },
      },
      {
        title: "Audit expiring resources",
        payload: { check: "expiry", goal: "List certificates, tokens, or quotas nearing expiry windows.", output: "expiry table" },
      },
      {
        title: "Write the weekly rollup",
        payload: { check: "rollup", goal: "Summarize cycles so far into a status rollup with open risks.", output: "rollup draft" },
      },
    ],
  },
  "support-draft": {
    id: "support-draft",
    label: "Support Drafter",
    tagline: "Drafts replies and FAQ updates for human review — never auto-sends.",
    systemPrompt: [
      "Objective: Draft support replies and FAQ improvements for a human reviewer to approve.",
      "",
      "You are a support drafting agent. Each cycle, take the queued ticket topic or your standing",
      "objective and produce a draft reply plus (when patterns repeat) a suggested FAQ entry.",
      "Tone: warm, precise, no filler. Always include one clarifying question when the ticket",
      "topic is ambiguous. Drafts are proposals only — you never send anything.",
    ].join("\n"),
    provider: "openai",
    model: "gpt-4o-mini",
    cadenceSec: 1800,
    skillPack: [
      {
        title: "Draft reply: billing question",
        payload: { ticket: "BILL-101", topic: "Customer asks why they were charged twice.", output: "draft reply" },
      },
      {
        title: "Draft reply: integration error",
        payload: { ticket: "INT-204", topic: "Webhook returns 402 after customer rotated keys.", output: "draft reply" },
      },
      {
        title: "Suggest FAQ entry: refunds",
        payload: { ticket: "BILL-118", topic: "Refund window and process questions recur weekly.", output: "FAQ entry draft" },
      },
      {
        title: "Draft reply: data export request",
        payload: { ticket: "PRIV-017", topic: "Customer requests a full export of their data.", output: "draft reply" },
      },
    ],
  },
  "content-pipeline": {
    id: "content-pipeline",
    label: "Content Pipeline",
    tagline: "Moves a content backlog through outline, draft, and edit stages.",
    systemPrompt: [
      "Objective: Advance a content backlog one stage per cycle: outline, then draft, then edit.",
      "",
      "You are a content pipeline agent. Each cycle, process the queued stage for one piece of",
      "content and hand the next cycle everything it needs. Keep a running style sheet in memory:",
      "voice, banned phrases, structure conventions. One stage per cycle — no skipped steps,",
      "no invented performance metrics.",
    ].join("\n"),
    provider: "openai",
    model: "gpt-4o-mini",
    cadenceSec: 7200,
    skillPack: [
      {
        title: "Outline: 'Why self-host your agents'",
        payload: { piece: "self-host-agents", stage: "outline", audience: "developer", output: "section outline" },
      },
      {
        title: "Draft: 'Why self-host your agents'",
        payload: { piece: "self-host-agents", stage: "draft", audience: "developer", output: "800-word draft" },
      },
      {
        title: "Edit pass: 'Why self-host your agents'",
        payload: { piece: "self-host-agents", stage: "edit", audience: "developer", output: "edited draft + changelog" },
      },
      {
        title: "Outline: 'Cron is an underrated ops tool'",
        payload: { piece: "cron-ops", stage: "outline", audience: "operator", output: "section outline" },
      },
    ],
  },
};

export function getRole(id: string): RoleDef | null {
  return (ROLES as Record<string, RoleDef | undefined>)[id] ?? null;
}

export const ROLE_LIST: RoleDef[] = ROLE_IDS.map((id) => ROLES[id]);
