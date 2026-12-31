import { encrypt, decrypt } from "./crypto";
import { readBlobJson, writeBlobJson } from "./memory";

/**
 * Per-agent secrets at rest. The plaintext API key NEVER leaves this
 * module in cleartext: it is AES-256-GCM encrypted (APP_ENCRYPTION_KEY)
 * and stored as ciphertext JSON in the blob store, indexed under the
 * logical blob key "secrets".
 */

const SECRETS_KEY = "secrets";

interface StoredSecrets {
  api_key_encrypted: string;
}

export async function storeAgentApiKey(agentId: string, plaintextApiKey: string): Promise<void> {
  await writeBlobJson(agentId, SECRETS_KEY, {
    api_key_encrypted: encrypt(plaintextApiKey),
  } satisfies StoredSecrets);
}

/** Returns the plaintext key only to the LLM client layer. null if none stored. */
export async function getStoredAgentApiKey(agentId: string): Promise<string | null> {
  const secrets = await readBlobJson<StoredSecrets>(agentId, SECRETS_KEY);
  if (!secrets?.api_key_encrypted) return null;
  return decrypt(secrets.api_key_encrypted);
}
