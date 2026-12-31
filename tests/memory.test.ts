import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { seedAgent, setupTestDb, useTempBlobDir } from "./helpers";
import { getBlobStore, LocalBlobStore } from "@/lib/blob";
import { listMemoryKeys, readAgentMemory, writeAgentMemory, type AgentMemory } from "@/lib/memory";
import { storeAgentApiKey, getStoredAgentApiKey } from "@/lib/agent-secrets";

describe("memory (LocalBlob fallback)", () => {
  beforeAll(async () => {
    await setupTestDb();
    useTempBlobDir();
    process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    await seedAgent({ id: "agent-a", name: "Agent A" });
    await seedAgent({ id: "agent-b", name: "Agent B" });
  });

  it("uses the LocalBlob fallback when BLOB_READ_WRITE_TOKEN is unset", () => {
    expect(getBlobStore()).toBeInstanceOf(LocalBlobStore);
  });

  it("write JSON memory -> read back identical", async () => {
    const mem: AgentMemory = {
      objective: "Watch the depot and log drift",
      last_reply: null,
      history: [{ at: "2026-01-01T00:00:00.000Z", task: "bootstrap", summary: "first cycle" }],
      notes: ["note-1", "note-2"],
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    await writeAgentMemory("agent-a", mem);
    const read = await readAgentMemory("agent-a");
    expect(read).not.toBeNull();
    expect(read).toEqual(mem); // identical, updated_at untouched
  });

  it("blob store roundtrip at the storage level", async () => {
    const store = getBlobStore();
    const payload = JSON.stringify({ hello: "world", nested: { n: 1 } });
    const { url } = await store.put("agents/agent-a/scratch.json", payload);
    expect(await store.get(url)).toBe(payload);
  });

  it("list keys per agent (memory + secrets rows)", async () => {
    await storeAgentApiKey("agent-a", "sk-test-0123456789abcdef");
    const keysA = (await listMemoryKeys("agent-a")).map((k) => k.key);
    expect(keysA).toContain("memory");
    expect(keysA).toContain("secrets");
    const keysB = (await listMemoryKeys("agent-b")).map((k) => k.key);
    expect(keysB).toEqual([]);
  });

  it("isolation between agents: A's memory is not B's", async () => {
    const memB: AgentMemory = {
      objective: "Different objective",
      last_reply: "reply from B",
      history: [],
      notes: [],
      updated_at: "2026-01-02T00:00:00.000Z",
    };
    await writeAgentMemory("agent-b", memB);

    const readA = await readAgentMemory("agent-a");
    const readB = await readAgentMemory("agent-b");
    expect(readA?.objective).toBe("Watch the depot and log drift");
    expect(readB?.objective).toBe("Different objective");
    expect(readB?.last_reply).toBe("reply from B");
  });

  it("stored API key roundtrips through encryption (never plaintext on disk)", async () => {
    const key = await getStoredAgentApiKey("agent-a");
    expect(key).toBe("sk-test-0123456789abcdef");
    // ciphertext blob exists on disk but must not contain the plaintext
    const store = getBlobStore();
    const urls = await store.list("agents/agent-a/secrets");
    expect(urls.length).toBe(1);
    const raw = await store.get(urls[0]);
    expect(raw).not.toContain("sk-test-0123456789abcdef");
  });

  it("rejects blob paths that try to escape the storage root", async () => {
    const store = getBlobStore();
    await expect(store.put("../../etc/passwd", "nope")).rejects.toThrow(/Unsafe blob path/);
    await expect(store.get("local:../../etc/passwd")).rejects.toThrow(/Unsafe blob path/);
  });
});
