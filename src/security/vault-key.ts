/**
 * Resolves the 32-byte local master key used by the token vault and cache encryption.
 *
 * Resolution order:
 *  1. `CHARTBRIDGE_VAULT_KEY` passphrase -> scrypt-derived key (salt persisted locally).
 *  2. Otherwise a random key generated once and stored at `<dataDir>/vault.key` with 0600
 *     permissions (user-local secret; never leaves the machine).
 *
 * OS keychain integration (macOS Keychain / libsecret / Windows Credential Manager) is a
 * planned `KeychainBackend`; v1 intentionally avoids native keychain dependencies.
 */
import { randomBytes, scryptSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KEY_LENGTH } from "./aes-gcm.js";

export function ensurePrivateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dir, 0o700);
  } catch {
    // best effort on non-POSIX filesystems
  }
}

function writePrivateFile(path: string, data: Buffer | string): void {
  writeFileSync(path, data, { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {
    // best effort on non-POSIX filesystems
  }
}

export function resolveVaultKey(dataDir: string, passphrase?: string): Buffer {
  ensurePrivateDir(dataDir);
  if (passphrase) {
    if (passphrase.length < 12) {
      throw new Error("CHARTBRIDGE_VAULT_KEY must be at least 12 characters");
    }
    const saltPath = join(dataDir, "vault.salt");
    let salt: Buffer;
    if (existsSync(saltPath)) {
      salt = readFileSync(saltPath);
    } else {
      salt = randomBytes(16);
      writePrivateFile(saltPath, salt);
    }
    return scryptSync(passphrase, salt, KEY_LENGTH, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  }

  const keyPath = join(dataDir, "vault.key");
  if (existsSync(keyPath)) {
    const key = Buffer.from(readFileSync(keyPath, "utf8").trim(), "base64");
    if (key.length !== KEY_LENGTH) throw new Error("vault.key is corrupt (expected 32 bytes)");
    return key;
  }
  const key = randomBytes(KEY_LENGTH);
  writePrivateFile(keyPath, key.toString("base64"));
  return key;
}
