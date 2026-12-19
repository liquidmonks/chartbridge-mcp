import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EncryptedFileTokenStore } from "../src/auth/token-store.js";
import { open, seal, sealToString, openFromString } from "../src/security/aes-gcm.js";
import { resolveVaultKey } from "../src/security/vault-key.js";

const TOKENS = {
  accessToken: "synthetic-access-token-ABC123",
  refreshToken: "synthetic-refresh-token-XYZ789",
  tokenType: "Bearer",
  expiresAt: 2_000_000_000_000,
  grantedScopes: ["patient/Patient.read"],
  patientId: "synthetic-patient-001",
  obtainedAt: 1_700_000_000_000,
  tokenEndpoint: "https://fhir.example.test/oauth2/token",
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "chartbridge-test-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("AES-256-GCM", () => {
  it("round-trips and detects tampering / wrong AAD", () => {
    const key = Buffer.alloc(32, 7);
    const box = seal("hello", key, "aad");
    expect(open(box, key, "aad").toString()).toBe("hello");
    expect(() => open(box, key, "other")).toThrow();
    const tampered = { ...box, ct: Buffer.from("x").toString("base64") };
    expect(() => open(tampered, key, "aad")).toThrow();
    expect(openFromString(sealToString("hi", key), key)).toBe("hi");
  });

  it("uses a fresh IV per seal", () => {
    const key = Buffer.alloc(32, 1);
    expect(seal("same", key).iv).not.toBe(seal("same", key).iv);
  });
});

describe("vault key", () => {
  it("generates and reuses a 0600 random key file", () => {
    const k1 = resolveVaultKey(dir);
    const k2 = resolveVaultKey(dir);
    expect(k1.equals(k2)).toBe(true);
    if (process.platform !== "win32") {
      expect(statSync(join(dir, "vault.key")).mode & 0o777).toBe(0o600);
      expect(statSync(dir).mode & 0o777).toBe(0o700);
    }
  });

  it("derives a stable key from a passphrase", () => {
    const k1 = resolveVaultKey(dir, "correct horse battery staple");
    const k2 = resolveVaultKey(dir, "correct horse battery staple");
    const k3 = resolveVaultKey(dir, "a different passphrase!");
    expect(k1.equals(k2)).toBe(true);
    expect(k1.equals(k3)).toBe(false);
    expect(() => resolveVaultKey(dir, "short")).toThrow();
  });
});

describe("EncryptedFileTokenStore", () => {
  it("stores tokens encrypted on disk and round-trips them", async () => {
    const store = new EncryptedFileTokenStore(dir, resolveVaultKey(dir));
    await store.set("epic-fhir", TOKENS);
    const raw = readFileSync(join(dir, "tokens.enc"), "utf8");
    expect(raw).not.toContain(TOKENS.accessToken);
    expect(raw).not.toContain(TOKENS.refreshToken);
    expect(raw).not.toContain(TOKENS.patientId);
    expect(await store.get("epic-fhir")).toEqual(TOKENS);
    expect(await store.list()).toEqual(["epic-fhir"]);
    if (process.platform !== "win32") expect(statSync(join(dir, "tokens.enc")).mode & 0o777).toBe(0o600);
  });

  it("fails closed with the wrong key or a tampered file", async () => {
    const store = new EncryptedFileTokenStore(dir, resolveVaultKey(dir));
    await store.set("epic-fhir", TOKENS);
    const wrong = new EncryptedFileTokenStore(dir, Buffer.alloc(32, 9));
    await expect(wrong.get("epic-fhir")).rejects.toThrow(/decrypt/);

    const file = JSON.parse(readFileSync(join(dir, "tokens.enc"), "utf8"));
    file.entries["google-health"] = file.entries["epic-fhir"]; // provider-swap attack
    writeFileSync(join(dir, "tokens.enc"), JSON.stringify(file));
    await expect(store.get("google-health")).rejects.toThrow(/decrypt/);
  });

  it("deletes tokens and removes the file when empty", async () => {
    const store = new EncryptedFileTokenStore(dir, resolveVaultKey(dir));
    await store.set("epic-fhir", TOKENS);
    await store.delete("epic-fhir");
    expect(await store.get("epic-fhir")).toBeUndefined();
    expect(() => statSync(join(dir, "tokens.enc"))).toThrow();
  });
});
