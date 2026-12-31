/**
 * Encrypted local token vault.
 *
 * Tokens for each provider are serialized to JSON and sealed with AES-256-GCM (provider id
 * bound as AAD) into `<dataDir>/tokens.enc` (0600). The key comes from `resolveVaultKey`.
 * Nothing is ever written in plaintext and nothing leaves the machine.
 */
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { open, seal, type SealedBox } from "../security/aes-gcm.js";
import { ensurePrivateDir } from "../security/vault-key.js";
import { DynamicClientSchema } from "./dcr.js";
import { DEFAULT_PROFILE_ID, normalizeProfileId } from "../profiles.js";
import type { StoredTokenSet } from "./oauth.js";

export type BaseProviderId = "epic-fhir" | "google-health" | "google-calendar";
export type ProviderId = BaseProviderId | `${BaseProviderId}:${string}`;

/**
 * Resolve the encrypted vault key for a provider and optional profile.
 * The primary ("default") profile uses the legacy bare provider id ("google-health",
 * "epic-fhir") so existing vaults remain 100% compatible without re-encryption.
 */
export function providerTokenKey(provider: BaseProviderId, profile?: string): ProviderId {
  const norm = normalizeProfileId(profile);
  return norm === DEFAULT_PROFILE_ID ? provider : `${provider}:${norm}`;
}

/** Parse a stored vault key into its base provider and normalized profile id. */
export function parseTokenKey(key: ProviderId): { provider: BaseProviderId; profile: string } {
  const idx = key.indexOf(":");
  if (idx < 0) return { provider: key as BaseProviderId, profile: DEFAULT_PROFILE_ID };
  return {
    provider: key.slice(0, idx) as BaseProviderId,
    profile: normalizeProfileId(key.slice(idx + 1)),
  };
}

export interface TokenStore {
  get(provider: ProviderId): Promise<StoredTokenSet | undefined>;
  set(provider: ProviderId, tokens: StoredTokenSet): Promise<void>;
  delete(provider: ProviderId): Promise<void>;
  list(): Promise<ProviderId[]>;
}

/**
 * Planned OS keychain backend (macOS Keychain, libsecret, Windows Credential Manager).
 * Implementations must satisfy the same `TokenStore` contract.
 */
export type KeychainBackend = TokenStore;

const StoredTokenSetSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  tokenType: z.string(),
  expiresAt: z.number().optional(),
  grantedScopes: z.array(z.string()),
  patientId: z.string().optional(),
  obtainedAt: z.number(),
  tokenEndpoint: z.string().optional(),
  dynamicClient: DynamicClientSchema.optional(),
});

const SealedBoxSchema = z.object({ v: z.number(), iv: z.string(), tag: z.string(), ct: z.string() });
const VaultFileSchema = z.object({
  format: z.literal("chartbridge-token-vault"),
  version: z.literal(1),
  entries: z.record(z.string(), SealedBoxSchema),
});

type VaultFile = z.infer<typeof VaultFileSchema>;

export class EncryptedFileTokenStore implements TokenStore {
  private readonly path: string;

  constructor(
    private readonly dataDir: string,
    private readonly key: Buffer,
    fileName = "tokens.enc",
  ) {
    this.path = join(dataDir, fileName);
  }

  private read(): VaultFile {
    if (!existsSync(this.path)) return { format: "chartbridge-token-vault", version: 1, entries: {} };
    const parsed = VaultFileSchema.safeParse(JSON.parse(readFileSync(this.path, "utf8")));
    if (!parsed.success) throw new Error("Token vault file is corrupt or has an unknown format");
    return parsed.data;
  }

  private write(file: VaultFile): void {
    ensurePrivateDir(this.dataDir);
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(file), { mode: 0o600 });
    try {
      chmodSync(tmp, 0o600);
    } catch {
      // best effort on non-POSIX filesystems
    }
    renameSync(tmp, this.path);
  }

  async get(provider: ProviderId): Promise<StoredTokenSet | undefined> {
    const box = this.read().entries[provider] as SealedBox | undefined;
    if (!box) return undefined;
    let plaintext: string;
    try {
      plaintext = open(box, this.key, provider).toString("utf8");
    } catch {
      throw new Error(`Unable to decrypt stored tokens for ${provider} (wrong vault key or tampered file)`);
    }
    return StoredTokenSetSchema.parse(JSON.parse(plaintext)) as StoredTokenSet;
  }

  async set(provider: ProviderId, tokens: StoredTokenSet): Promise<void> {
    const file = this.read();
    file.entries[provider] = seal(JSON.stringify(tokens), this.key, provider);
    this.write(file);
  }

  async delete(provider: ProviderId): Promise<void> {
    const file = this.read();
    delete file.entries[provider];
    if (Object.keys(file.entries).length === 0) {
      rmSync(this.path, { force: true });
      return;
    }
    this.write(file);
  }

  async list(): Promise<ProviderId[]> {
    return Object.keys(this.read().entries) as ProviderId[];
  }
}

/** In-memory store for tests and ephemeral sessions. */
export class MemoryTokenStore implements TokenStore {
  private readonly map = new Map<ProviderId, StoredTokenSet>();
  async get(p: ProviderId) {
    return this.map.get(p);
  }
  async set(p: ProviderId, t: StoredTokenSet) {
    this.map.set(p, t);
  }
  async delete(p: ProviderId) {
    this.map.delete(p);
  }
  async list() {
    return [...this.map.keys()];
  }
}
