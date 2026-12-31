import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { blobState } from "@/db/schema";
import { getBlobStore } from "./blob";

/**
 * Per-agent structured JSON memory, stored in the blob store and indexed
 * in the blob_state table (logical key "memory"). The blob content is
 * the source of truth; the row is the addressable index.
 */

export const MEMORY_KEY = "memory";

export interface MemoryHistoryEntry {
  at: string;
  task: string | null;
  summary: string;
}

export interface AgentMemory {
  objective: string;
  last_reply: string | null;
  history: MemoryHistoryEntry[];
  notes: string[];
  updated_at?: string;
}

export type StoredAgentMemory = AgentMemory & { updated_at: string };

export interface BlobKeyInfo {
  key: string;
  blobUrl: string;
  updatedAt: Date;
}

function blobPath(agentId: string, key: string): string {
  return `agents/${agentId}/${key}.json`;
}

export async function readAgentMemory(agentId: string): Promise<StoredAgentMemory | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(blobState)
    .where(eq(blobState.agentId, agentId))
    .orderBy(asc(blobState.updatedAt));
  const row = rows.find((r) => r.key === MEMORY_KEY);
  if (!row) return null;
  try {
    const store = getBlobStore();
    const text = await store.get(row.blobUrl);
    const parsed = JSON.parse(text) as StoredAgentMemory;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.history)) return null;
    return parsed;
  } catch {
    // Blob missing or unreadable (e.g. pointing at a fresh disk) — treat
    // honestly as "no memory" rather than crashing the heartbeat loop.
    return null;
  }
}

export async function writeAgentMemory(agentId: string, memory: AgentMemory): Promise<StoredAgentMemory> {
  const store = getBlobStore();
  const stored: StoredAgentMemory = {
    ...memory,
    updated_at: memory.updated_at ?? new Date().toISOString(),
  };
  const { url } = await store.put(blobPath(agentId, MEMORY_KEY), JSON.stringify(stored, null, 2));
  await upsertBlobState(agentId, MEMORY_KEY, url);
  return stored;
}

export async function listMemoryKeys(agentId: string): Promise<BlobKeyInfo[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(blobState)
    .where(eq(blobState.agentId, agentId))
    .orderBy(asc(blobState.key));
  return rows.map((r) => ({ key: r.key, blobUrl: r.blobUrl, updatedAt: r.updatedAt }));
}

export async function upsertBlobState(agentId: string, key: string, blobUrl: string): Promise<void> {
  const db = getDb();
  await db
    .insert(blobState)
    .values({
      id: randomUUID(),
      agentId,
      key,
      blobUrl,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [blobState.agentId, blobState.key],
      set: { blobUrl, updatedAt: new Date() },
    });
}

export async function readBlobJson<T>(agentId: string, key: string): Promise<T | null> {
  const db = getDb();
  const rows = await db.select().from(blobState).where(eq(blobState.agentId, agentId));
  const row = rows.find((r) => r.key === key);
  if (!row) return null;
  try {
    const text = await getBlobStore().get(row.blobUrl);
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function writeBlobJson(agentId: string, key: string, value: unknown): Promise<string> {
  const store = getBlobStore();
  const { url } = await store.put(blobPath(agentId, key), JSON.stringify(value, null, 2));
  await upsertBlobState(agentId, key, url);
  return url;
}
