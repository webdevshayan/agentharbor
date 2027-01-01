import { timingSafeEqual } from "node:crypto";

/**
 * Auth for the /api/agents control plane (list, inspect, create, run).
 * There is no session auth in this app, so every control-plane request must
 * present `Authorization: Bearer $ADMIN_SECRET`. Fail closed: when
 * ADMIN_SECRET is unset, endpoints return 503 instead of serving traffic.
 *
 * Returns a Response to reject the request, or null when authorized.
 */
export function adminAuthFailure(request: Request): Response | null {
  const secret = process.env.ADMIN_SECRET?.trim();
  if (!secret) {
    return Response.json(
      {
        error: "API auth is not configured: ADMIN_SECRET is unset.",
        hint: "Set ADMIN_SECRET (e.g. `openssl rand -hex 32`) and send it as 'Authorization: Bearer <ADMIN_SECRET>'.",
      },
      { status: 503 },
    );
  }
  const auth = request.headers.get("authorization") ?? "";
  const presented = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const a = Buffer.from(presented);
  const b = Buffer.from(secret);
  const ok = a.length === b.length && timingSafeEqual(a, b);
  if (!ok) {
    return Response.json({ error: "Unauthorized: missing or invalid bearer token." }, { status: 401 });
  }
  return null;
}
