const KIND_CLASS: Record<string, string> = {
  active: "pill-active",
  paused: "pill-paused",
  ok: "pill-ok",
  error: "pill-error",
  pending: "pill-pending",
  done: "pill-done",
  failed: "pill-failed",
  rose: "pill-rose",
};

/** Mono uppercase status pill ("ACTIVE", "ERROR", "PENDING"...). */
export function StatusPill({ kind, label }: { kind: string; label?: string }) {
  return <span className={`pill ${KIND_CLASS[kind] ?? "pill-paused"}`}>{label ?? kind}</span>;
}
