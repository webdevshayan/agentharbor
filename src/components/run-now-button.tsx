"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Outcome {
  ok?: boolean;
  error?: string;
  heartbeat?: { reply?: string | null; tokensIn?: number; tokensOut?: number; taskTitle?: string | null };
}

/** Run-now button: POSTs /api/agents/[id]/run and surfaces the honest outcome. */
export function RunNowButton({ agentId, compact = false }: { agentId: string; compact?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "running" | "done" | "blocked">("idle");
  const [message, setMessage] = useState<string>("");

  async function run() {
    setState("running");
    setMessage("");
    try {
      const res = await fetch(`/api/agents/${agentId}/run`, { method: "POST" });
      const data = (await res.json()) as Outcome;
      if (res.status === 429) {
        setState("blocked");
        setMessage(data.error ?? "Rate limited.");
        return;
      }
      if (res.status === 503) {
        setState("blocked");
        setMessage(data.error ?? "Not configured.");
        return;
      }
      if (!res.ok) {
        setState("blocked");
        setMessage(data.error ?? "Run failed.");
        return;
      }
      if (data.ok) {
        setState("done");
        setMessage(
          `Cycle ok · ${data.heartbeat?.taskTitle ?? "standing objective"} · ${data.heartbeat?.tokensIn ?? 0}+${data.heartbeat?.tokensOut ?? 0} tok`,
        );
      } else {
        setState("blocked");
        setMessage(data.error ?? "Heartbeat errored.");
      }
      router.refresh();
    } catch (err) {
      setState("blocked");
      setMessage(err instanceof Error ? err.message : "Run failed.");
    }
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" onClick={run} disabled={state === "running"} className="btn btn-accent px-3 py-1 text-xs">
        {state === "running" ? "Running…" : "Run now"}
      </button>
      {compact && message ? null : message ? (
        <span className="micro max-w-[34ch] normal-case tracking-normal text-[10px] whitespace-normal text-ink-soft">
          {message}
        </span>
      ) : null}
    </span>
  );
}
