import { defineConfig } from "drizzle-kit";

// Works against a local file (DATABASE_URL=file:local.db) or a remote Turso
// URL — drizzle-kit uses @libsql/client under the hood for both.
export default defineConfig({
  dialect: "turso",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "file:local.db",
    authToken: process.env.DATABASE_AUTH_TOKEN,
  },
});
