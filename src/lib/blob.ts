import { mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

/**
 * Blob storage abstraction with two honest implementations:
 *
 *  - VercelBlobStore: used when BLOB_READ_WRITE_TOKEN is set. Objects get
 *    random-suffix URLs (not guessable).
 *  - LocalBlobStore:  dev-mode fallback writing under .data/blobs/ (root
 *    overridable via AGENTHARBOR_BLOB_DIR for tests). NOT durable, NOT
 *    replicated — clearly labelled in the README as local dev mode.
 *
 * Both expose the SAME interface: put / get / list.
 */

export interface PutResult {
  url: string;
}

export interface BlobStore {
  put(path: string, body: string): Promise<PutResult>;
  get(url: string): Promise<string>;
  list(prefix?: string): Promise<string[]>;
}

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Normalize + validate a blob path. Throws on traversal attempts. */
export function sanitizeBlobPath(path: string): string {
  const segments = path.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) throw new Error("Blob path must not be empty.");
  for (const segment of segments) {
    if (segment === "." || segment === ".." || segment.includes("\\") || !SAFE_SEGMENT.test(segment)) {
      throw new Error(`Unsafe blob path segment: "${segment}"`);
    }
  }
  return segments.join("/");
}

export class LocalBlobStore implements BlobStore {
  constructor(readonly root: string) {}

  private resolveWithin(urlOrPath: string): string {
    const rel = urlOrPath.startsWith("local:") ? urlOrPath.slice("local:".length) : urlOrPath;
    const safe = sanitizeBlobPath(rel.replace(/^\/+/, ""));
    const full = resolve(this.root, safe);
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new Error(`Blob path escapes storage root: ${rel}`);
    }
    return full;
  }

  async put(path: string, body: string): Promise<PutResult> {
    const safe = sanitizeBlobPath(path);
    const full = resolve(this.root, safe);
    if (!full.startsWith(this.root + sep)) throw new Error(`Blob path escapes storage root: ${path}`);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body, "utf8");
    return { url: `local:${safe}` };
  }

  async get(url: string): Promise<string> {
    return readFileSync(this.resolveWithin(url), "utf8");
  }

  async list(prefix = ""): Promise<string[]> {
    const safePrefix = prefix ? sanitizeBlobPath(prefix) : "";
    const results: string[] = [];
    const walk = (dir: string) => {
      let entries;
      try {
        entries = readdirSync(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else {
          const rel = full.slice(this.root.length + sep.length);
          if (!safePrefix || rel.startsWith(safePrefix)) results.push(`local:${rel}`);
        }
      }
    };
    walk(this.root);
    return results.sort();
  }
}

export class VercelBlobStore implements BlobStore {
  constructor(private readonly token: string) {}

  async put(path: string, body: string): Promise<PutResult> {
    const safe = sanitizeBlobPath(path);
    const { put } = await import("@vercel/blob");
    const result = await put(safe, body, {
      // Private access: reads require the token, not just the URL.
      access: "private",
      token: this.token,
      addRandomSuffix: true, // URLs are random-suffixed: not guessable
    });
    return { url: result.url };
  }

  async get(url: string): Promise<string> {
    const { get } = await import("@vercel/blob");
    const res = await get(url, { access: "private", token: this.token });
    if (!res || res.statusCode !== 200 || !res.stream) {
      throw new Error(`Blob not found or not modified: ${url}`);
    }
    const text = await new Response(res.stream).text();
    return text;
  }

  async list(prefix = ""): Promise<string[]> {
    const { list } = await import("@vercel/blob");
    const res = await list({ prefix: prefix || undefined, token: this.token });
    return res.blobs.map((b) => b.url);
  }
}

/** Lazily pick the honest implementation for the current environment. */
export function getBlobStore(): BlobStore {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (token) return new VercelBlobStore(token);
  const root = process.env.AGENTHARBOR_BLOB_DIR?.trim() || ".data/blobs";
  return new LocalBlobStore(resolve(root));
}
