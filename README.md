# AgentHarbor

A one-command, self-hosted 24/7 AI agent template. Next.js dashboard, cron-driven heartbeat loop, Blob-backed memory. Every agent you onboard gets a standing objective, a declarative skill pack (task queue), a heartbeat cadence, and structured memory that survives across cycles.

No vendor lock-in: agents talk to any OpenAI-compatible endpoint (OpenAI, OpenRouter, LiteLLM, vLLM, Ollama via gateway) — or run fully offline with `LLM_PROVIDER=mock`.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fwebdevshayan%2Fagentharbor&env=DATABASE_URL,APP_ENCRYPTION_KEY,CRON_SECRET,OPENAI_API_KEY,BLOB_READ_WRITE_TOKEN)

## What it does

1. **Onboard** an agent in 3 steps: paste an API key (encrypted at rest, never returned), pick a role (4 built-in templates with default skill packs), set the heartbeat cadence (5 min – 24 h).
2. **Heartbeat loop**: a cron endpoint (`/api/cron/heartbeat`, every 5 minutes via `vercel.json`) runs every *due* agent — each cycle picks the next pending task (or the standing objective), assembles system prompt + memory context, calls the LLM, writes updated memory, and records a heartbeat row with token usage.
3. **Watch** it from the dashboard: stat rail (active agents, heartbeats 24 h, token spend 24 h, erroring agents), fleet table with status pills and last errors, per-agent heartbeat log, task queue, and spend.

## Local quickstart

```bash
npm install
npm run keys:generate   # prints a fresh 32-byte base64 APP_ENCRYPTION_KEY (never persisted)
cp .env.example .env    # paste the key into APP_ENCRYPTION_KEY; set LLM_PROVIDER=mock for offline dev
npm run db:push         # creates local.db (libsql file database) from the drizzle schema
npm run dev             # dashboard at http://localhost:3000
```

To let heartbeats run locally without a real LLM key, set `LLM_PROVIDER=mock`. To hit a real provider, set `OPENAI_API_KEY` (or `OPENROUTER_API_KEY`) and leave `LLM_PROVIDER` empty. The cron endpoint can be driven by anything that sends `Authorization: Bearer $CRON_SECRET`:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/heartbeat
```

## Deploy

Click the Deploy button above, or `vercel`. Point `DATABASE_URL` at a [Turso](https://turso.tech) database (`libsql://…` — same code path as the local file DB through `libsql`), create a Vercel Blob store for memory, and set the environment variables below. `vercel.json` registers the `*/5 * * * *` cron that drives the heartbeat loop; Vercel sends it authenticated with `CRON_SECRET` automatically.

## Environment

| Variable | Required | What it is |
| --- | --- | --- |
| `DATABASE_URL` | yes | LibSQL/Turso URL. `file:local.db` locally, `libsql://<db>.turso.io` in prod. |
| `APP_ENCRYPTION_KEY` | yes (for stored agent keys) | 32-byte base64 AES-256-GCM key. `npm run keys:generate` prints one. Without it, storing per-agent keys is refused with a clear 503 — nothing is faked. |
| `CRON_SECRET` | yes (for the cron loop) | Bearer secret for `/api/cron/heartbeat`. Unset → endpoint returns 503 (loop disabled, honestly). |
| `ADMIN_SECRET` | yes (for the API) | Bearer secret for `/api/agents/*` (list, inspect, create, run). Unset → those endpoints return 503 (fail closed). |
| `LLM_PROVIDER` | no | `mock` (offline deterministic), `openai`, `openrouter`. Empty + a key = OpenAI-compatible default. |
| `OPENAI_API_KEY` | no | OpenAI-compatible API key. Also the fallback for agents without a stored key. |
| `OPENAI_BASE_URL` | no | Override the chat-completions base URL (default `https://api.openai.com/v1`). |
| `OPENROUTER_API_KEY` | no | Used when `LLM_PROVIDER=openrouter` (or when the base URL is OpenRouter). |
| `BLOB_READ_WRITE_TOKEN` | no | Vercel Blob token for durable memory. Unset → local-disk fallback (dev mode, below). |

## Architecture

```
┌────────────────────────── Next.js (App Router) ──────────────────────────┐
│  Dashboard (server components + client islands)                          │
│    /                 stat rail + fleet table + run-now                   │
│    /agents/[id]      heartbeat log · task queue · spend · config         │
│    /onboarding       3-step wizard: key → role → cadence                 │
│  API                                                                 │
│    POST /api/agents              create agent (+ role skill pack seed)   │
│    GET  /api/agents              workspace-scoped list                   │
│    GET  /api/agents/[id]         detail: heartbeats, tasks, spend        │
│    POST /api/agents/[id]/run     run one heartbeat now (5/min/agent)     │
│    GET/POST /api/cron/heartbeat  Bearer CRON_SECRET; iterates due agents │
└──────────────┬───────────────────────────────┬───────────────────────────┘
               │ libsql (drizzle-orm)          │ blob store
               ▼                               ▼
        Turso / local.db                 Vercel Blob (.data/blobs fallback)
        workspaces · agents ·            per-agent memory JSON +
        heartbeats · tasks ·             encrypted API-key ciphertext,
        blob_state index                 random-suffix URLs
```

- **Heartbeat engine** (`src/lib/heartbeat.ts`): due check (`now - last started_at >= cadence_sec`, never-run agents due immediately) → task pick → prompt assembly (system prompt + memory JSON + task payload) → LLM call (30 s abort budget) → memory write → heartbeat row → task marked done/failed.
- **Scheduler** (`src/lib/scheduler.ts`): `dueAgents(now)` — sequential iteration keeps the loop predictable and cheap.
- **Memory** (`src/lib/memory.ts`): structured JSON per agent behind one interface; `@vercel/blob` when `BLOB_READ_WRITE_TOKEN` is set, local disk otherwise (honest dev mode, not durable).
- **Secrets at rest** (`src/lib/crypto.ts`, `src/lib/agent-secrets.ts`): per-agent API keys are AES-256-GCM encrypted with `APP_ENCRYPTION_KEY` before storage and never returned by any API.
- **Input hardening** (`src/lib/validate.ts`): prompts stripped of control characters, capped at 8k chars, rejected on instruction-override patterns; task payloads zod-validated with size/depth caps; cadence bounded 300–86400 s.

## Security notes

- Per-agent API keys are encrypted (AES-256-GCM) and stored only as ciphertext; no API ever echoes them back.
- The cron endpoint requires `Authorization: Bearer $CRON_SECRET`; wrong/missing → 401, unset → 503.
- Run-now is rate limited (5/min/agent). Blob URLs use random suffixes and private access.
- `.env*` is git-ignored; `.env.example` ships empty values only. Nothing in this repo ever contains a real key.
- Prompts coming through onboarding are sanitized against control characters and embedded instruction-override patterns.

## Honest limitations

- **Rate limiting is per-instance.** The run-now limiter is an in-memory token bucket; on serverless each warm instance has its own bucket, so the 5/min/agent cap is per-instance, not global.
- **Hobby-plan cron granularity.** Vercel Hobby invokes cron jobs at most once per day; the `*/5 * * * *` schedule needs the Pro plan. On Hobby (or self-hosting), drive `/api/cron/heartbeat` from any external scheduler (GitHub Actions, cron-job.org, a Raspberry Pi cron) that sends the bearer secret.
- **Local blob mode is not durable.** Without `BLOB_READ_WRITE_TOKEN`, memory lives under `.data/blobs/` on one disk. Fine for dev and demos; use Vercel Blob (or point the same interface at your own store) for anything long-lived.
- **Sequential cron loop.** Due agents run one after another with a 30 s per-heartbeat LLM budget; a very large fleet could exceed a single invocation. Scale by pointing multiple schedulers at the same endpoint or sharding workspaces.
- **Mock mode is deterministic, not intelligent.** `LLM_PROVIDER=mock` exists for tests, CI, and offline demos — it never touches the network and never pretends to be a real model.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server |
| `npm run build` / `npm start` | production build / serve |
| `npm run type:check` | `tsc --noEmit` (strict) |
| `npm run test -- --run` | vitest suite (mock LLM, temp file DBs) |
| `npm run db:push` | drizzle-kit push — create/update tables |
| `npm run keys:generate` | print a fresh `APP_ENCRYPTION_KEY` (never persisted) |

## License

MIT — see [LICENSE.md](LICENSE.md).
