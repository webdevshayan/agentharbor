"use client";

/** Honest runtime error boundary (e.g. unreachable DATABASE_URL). */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card mx-auto mt-10 max-w-xl p-6">
      <p className="micro text-err">RUNTIME ERROR</p>
      <h2 className="display mt-2 text-2xl text-ink">The dashboard could not load</h2>
      <p className="mt-3 text-sm text-ink-soft">
        This is usually the database being unreachable or the schema not being pushed yet. Run{" "}
        <code className="font-mono text-ink">npm run db:push</code> and check{" "}
        <code className="font-mono text-ink">DATABASE_URL</code>.
      </p>
      <p className="mt-3 break-all font-mono text-xs text-ink-faint">{error.message}</p>
      <button type="button" onClick={reset} className="btn mt-5">
        Retry
      </button>
    </div>
  );
}
