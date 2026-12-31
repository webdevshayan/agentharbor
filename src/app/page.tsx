import Link from "next/link";
import { getDashboardStats, listAgentsWithState, type DashboardStats } from "@/lib/queries";
import { isEnvLLMConfigured, notConfiguredMessage } from "@/lib/llm";
import { StatusPill } from "@/components/status-pill";
import { RunNowButton } from "@/components/run-now-button";
import { formatCadence, formatRelative, formatTokens, truncate } from "@/lib/format";

export const dynamic = "force-dynamic";

function StatCard({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "err" | "rose" }) {
  return (
    <div className="card p-5">
      <p className="micro">{label}</p>
      <p className={`display mt-3 text-4xl ${tone === "err" ? "text-err" : tone === "rose" ? "text-rose" : "text-ink"}`}>
        {value}
      </p>
      <p className="mt-2 text-xs text-ink-soft">{hint}</p>
    </div>
  );
}

function StatRail({ stats }: { stats: DashboardStats }) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard
        label="AGENTS · ACTIVE"
        value={String(stats.activeAgents)}
        hint={`${stats.totalAgents} total, incl. paused`}
      />
      <StatCard label="HEARTBEATS · 24H" value={String(stats.heartbeats24h)} hint="cycles run in the last day" />
      <StatCard label="TOKEN SPEND · 24H" value={formatTokens(stats.tokens24h)} hint="tokens in + out, last day" tone="rose" />
      <StatCard
        label="AGENTS · ERRORING"
        value={String(stats.erroringAgents)}
        hint="latest cycle failed"
        tone={stats.erroringAgents > 0 ? "err" : undefined}
      />
    </div>
  );
}

export default async function DashboardPage() {
  const agents = await listAgentsWithState();
  const stats = await getDashboardStats(agents);
  const llmConfigured = isEnvLLMConfigured();

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="micro">MISSION CONTROL · CRON-DRIVEN · LOCAL-FIRST</p>
          <h1 className="display mt-2 text-4xl text-ink sm:text-5xl">Mission control</h1>
          <p className="mt-3 max-w-xl text-sm text-ink-soft">
            Every active agent runs its heartbeat on cadence, works its skill-pack queue, and writes
            what it learned to memory. You watch, you steer.
          </p>
        </div>
        <Link href="/onboarding" className="btn btn-accent no-underline">
          Onboard an agent
        </Link>
      </div>

      <StatRail stats={stats} />

      {!llmConfigured ? (
        <div className="card border-accent/40 bg-accent-soft p-4">
          <p className="micro text-accent-ink">LLM NOT CONFIGURED</p>
          <p className="mt-2 text-sm text-ink">{notConfiguredMessage()}</p>
        </div>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="display text-xl text-ink">Fleet</h2>
          <span className="micro">{agents.length} AGENT{agents.length === 1 ? "" : "S"}</span>
        </div>
        {agents.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="display text-xl text-ink">No agents docked yet</p>
            <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">
              Onboard your first agent: paste a key, pick a role with a built-in skill pack, set the
              cadence. It starts heartbeating immediately.
            </p>
            <Link href="/onboarding" className="btn mt-5 no-underline">
              Start onboarding
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr>
                  <th className="table-head">AGENT</th>
                  <th className="table-head">STATUS</th>
                  <th className="table-head">LAST HEARTBEAT</th>
                  <th className="table-head">CADENCE</th>
                  <th className="table-head">PENDING</th>
                  <th className="table-head">LAST ERROR</th>
                  <th className="table-head">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {agents.map((agent) => (
                  <tr key={agent.id} className="hover:bg-surface-2/60">
                    <td className="table-cell">
                      <Link href={`/agents/${agent.id}`} className="font-medium text-ink no-underline hover:text-accent-ink">
                        {agent.name}
                      </Link>
                      <div className="micro mt-1 text-[10px]">
                        {agent.llmProvider}
                        {agent.model ? ` · ${agent.model}` : ""}
                      </div>
                    </td>
                    <td className="table-cell">
                      <StatusPill kind={agent.status} />
                    </td>
                    <td className="table-cell">
                      <div className="text-ink">{formatRelative(agent.lastStartedAt)}</div>
                      {agent.lastStatus ? (
                        <div className="mt-1">
                          <StatusPill kind={agent.lastStatus} />
                        </div>
                      ) : (
                        <div className="micro mt-1 text-[10px]">NEVER RUN</div>
                      )}
                    </td>
                    <td className="table-cell text-ink-soft">{formatCadence(agent.cadenceSec)}</td>
                    <td className="table-cell text-ink-soft">{agent.pendingTasks}</td>
                    <td className="table-cell">
                      {agent.lastError ? (
                        <span className="text-xs text-err" title={agent.lastError}>
                          {truncate(agent.lastError, 60)}
                        </span>
                      ) : (
                        <span className="text-xs text-ink-faint">—</span>
                      )}
                    </td>
                    <td className="table-cell">
                      <div className="flex items-center gap-2">
                        <RunNowButton agentId={agent.id} compact />
                        <Link href={`/agents/${agent.id}`} className="micro no-underline hover:text-ink">
                          DETAIL
                        </Link>
                      </div>
                    </td>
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
