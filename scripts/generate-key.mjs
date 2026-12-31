#!/usr/bin/env node
// Prints a fresh 32-byte base64 key for APP_ENCRYPTION_KEY.
// NEVER persists, logs remotely, or reuses the key — it only prints once.
import { randomBytes } from "node:crypto";

const key = randomBytes(32).toString("base64");

console.log("");
console.log("Fresh APP_ENCRYPTION_KEY (32 bytes, base64):");
console.log("");
console.log(`  ${key}`);
console.log("");
console.log("Next steps:");
console.log("  1. Local dev: paste it into .env ->  APP_ENCRYPTION_KEY=<value>");
console.log("     (cp .env.example .env first; never commit .env)");
console.log("  2. Production: `vercel env add APP_ENCRYPTION_KEY production`");
console.log("     or add it in the Vercel dashboard under Settings > Environment Variables.");
console.log("");
console.log("This script does not write the key anywhere. If you lose it,");
console.log("stored agent API keys can no longer be decrypted — generate a");
console.log("new one and re-enter agent keys via onboarding.");
console.log("");
