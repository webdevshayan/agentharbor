/** Small presentation helpers shared by server components. */

export function formatRelative(date: Date | null): string {
  if (!date) return "never";
  const diffMs = Date.now() - date.getTime();
  const past = diffMs >= 0;
  const abs = Math.abs(diffMs);
  const mins = Math.floor(abs / 60_000);
  const label =
    abs < 45_000
      ? "just now"
      : mins < 60
        ? `${mins}m`
        : mins < 60 * 48
          ? `${Math.floor(mins / 60)}h`
          : `${Math.floor(mins / (60 * 24))}d`;
  if (label === "just now") return label;
  return past ? `${label} ago` : `in ${label}`;
}

export function formatCadence(sec: number): string {
  if (sec < 3600) return `every ${Math.round(sec / 60)} min`;
  if (sec < 86_400) return `every ${Math.round(sec / 3600)} h`;
  return "every 24 h";
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function truncate(text: string | null | undefined, max: number): string {
  if (!text) return "";
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export function formatDateTime(date: Date | null): string {
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDuration(startedAt: Date, finishedAt: Date | null): string {
  if (!finishedAt) return "—";
  const ms = finishedAt.getTime() - startedAt.getTime();
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
