import { randomUUID } from "node:crypto";

/**
 * Internal error handling for API routes: the detail (driver/DB messages)
 * stays server-side; the caller gets a generic message plus a correlation
 * id that can be matched against the logs.
 */
export function logInternalError(route: string, err: unknown): string {
  const errorId = randomUUID();
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;
  console.error(
    JSON.stringify({
      level: "error",
      route,
      error_id: errorId,
      message: message.slice(0, 300),
      stack: stack?.slice(0, 1500),
    }),
  );
  return errorId;
}
