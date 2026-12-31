import Link from "next/link";
import { notFound } from "next/navigation";
import { getAgentDetail } from "@/lib/queries";
import { StatusPill } from "@/components/status-pill";
import { RunNowButton } from "@/components/run-now-button";
import { formatCadence, formatDateTime, formatDuration, formatRelative, formatTokens, truncate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AgentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await getAgentDetail(id);
  if (!detail) notFound();

  const { agent, heartbeats, tasks, spend, memory } = detail;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="micro">
            <Link href="/" className="no-underline hover:text-ink">
              FLEET
            </Link>{" "}
            · AGENT DETAIL
          </p>
          <div className="mt-2 flex items-center gap-3">
            <h1 className="display text-4xl text-ink">{agent.name}</h1>
            <StatusPill kind={agent.status} />
          </div>
          <p className="micro mt-3 text-[11px]">
            {agent.llmProvider}
            {agent.model ? ` · ${agent.model}` : ""} · {formatCadence(agent.cadenceSec)} · CREATED{" "}
            {formatDateTime(agent.createdAt)}
          </p>
        </div>
        <RunNowButton agentId={agent.id} />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="card p-5">
          <p className="micro">TOKEN SPEND · 24H</p>
          <p className="display mt-3 text-3xl text-ink">{formatTokens(spend.tokens24h)}</p>
          <p className="mt-2 text-xs text-ink-soft">{formatTokens(spend.tokensAll)} all-time</p>
        </div>
        <div className="card p-5">
          <p className="micro">HEARTBEATS · 24H</p>
          <p className="display mt-3 text-3xl text-ink">{spend.heartbeats24h}</p>
          <p className="mt-2 text-xs text-ink-soft">
            {spend.heartbeatsAll} all-time · {spend.errorCount} errors
          </p>
        </div>
        <div className="card p-5">
          <p className="micro">TASK QUEUE</p>
          <p className="display mt-3 text-3xl text-ink">{tasks.filter((t) => t.status === "pending").length}</p>
          <p className="mt-2 text-xs text-ink-soft">
            {tasks.filter((t) => t.status === "done").length} done · {tasks.filter((t) => t.status === "failed").length}{" "}
            failed
          </p>
        </div>
        <div className="card p-5">
          <p className="micro">LAST CYCLE</p>
          <p className="display mt-3 text-3xl text-ink">{formatRelative(heartbeats[0]?.startedAt ?? null)}</p>
          <p className="mt-2 text-xs text-ink-soft">
            {heartbeats[0] ? (
              <StatusPill kind={heartbeats[0].status} />
            ) : (
              "no heartbeat recorded yet"
            )}
          </p>
        </div>
      </div>

      <section className="card p-5">
        <p className="micro">STANDING CONFIG</p>
        <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-surface-2 p-4 font-mono text-xs text-ink">
          {agent.systemPrompt}
        </pre>
        {memory ? (
          <p className="mt-3 text-xs text-ink-soft">
            <span className="micro text-[10px]">LAST REPLY · {formatRelative(new Date(memory.updated_at))}</span>
            <br />
            <span className="mt-1 block text-ink">{truncate(memory.last_reply, 280) || "—"}</span>
          </p>
        ) : (
          <p className="mt-3 text-xs text-ink-faint">No memory written yet — first cycle will create it.</p>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="display text-xl text-ink">Heartbeat log</h2>
          <span className="micro">LAST {heartbeats.length} CYCLES</span>
        </div>
        {heartbeats.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">
            No heartbeats yet. The cron loop (or Run now) will record cycles here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead>
                <tr>
                  <th className="table-head">STARTED</th>
                  <th className="table-head">DURATION</th>
                  <th className="table-head">STATUS</th>
                  <th className="table-head">TOKENS IN</th>
                  <th className="table-head">TOKENS OUT</th>
                  <th className="table-head">ERROR</th>
                </tr>
              </thead>
              <tbody>
                {heartbeats.map((hb) => (
                  <tr key={hb.id}>
                    <td className="table-cell text-ink">{formatDateTime(hb.startedAt)}</td>
                    <td className="table-cell text-ink-soft">{formatDuration(hb.startedAt, hb.finishedAt)}</td>
                    <td className="table-cell">
                      <StatusPill kind={hb.status} />
                    </td>
                    <td className="table-cell text-ink-soft">{hb.tokensIn}</td>
                    <td className="table-cell text-ink-soft">{hb.tokensOut}</td>
                    <td className="table-cell">
                      <span className="text-xs text-err" title={hb.error ?? undefined}>
                        {truncate(hb.error, 70) || "—"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="display text-xl text-ink">Skill-pack queue</h2>
          <span className="micro">{tasks.length} TASKS</span>
        </div>
        {tasks.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-soft">
            No tasks. The agent works from its standing objective until tasks are queued.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse">
              <thead>
                <tr>
                  <th className="table-head">TASK</th>
                  <th className="table-head">STATUS</th>
                  <th className="table-head">CREATED</th>
                  <th className="table-head">COMPLETED</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.id}>
                    <td className="table-cell text-ink">{task.title}</td>
                    <td className="table-cell">
                      <StatusPill kind={task.status} />
                    </td>
                    <td className="table-cell text-ink-soft">{formatDateTime(task.createdAt)}</td>
                    <td className="table-cell text-ink-soft">{formatDateTime(task.completedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
