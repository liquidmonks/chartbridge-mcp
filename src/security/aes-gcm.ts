/**
 * AES-256-GCM authenticated encryption helpers shared by the token vault and the cache.
 * Each call uses a fresh random 96-bit IV; the auth tag detects tampering.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const VERSION = 1;

export interface SealedBox {
  v: number;
  iv: string;
  tag: string;
  ct: string;
}

export function seal(plaintext: string | Buffer, key: Buffer, aad?: string): SealedBox {
  assertKey(key);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LENGTH });
  if (aad) cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    v: VERSION,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  };
}

export function open(box: SealedBox, key: Buffer, aad?: string): Buffer {
  assertKey(key);
  if (box.v !== VERSION) throw new Error(`Unsupported sealed box version: ${box.v}`);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(box.iv, "base64"), {
    authTagLength: TAG_LENGTH,
  });
  if (aad) decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(box.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(box.ct, "base64")), decipher.final()]);
}

/** Compact string encoding for storing a sealed box in a single SQLite TEXT column. */
export function sealToString(plaintext: string, key: Buffer, aad?: string): string {
  const b = seal(plaintext, key, aad);
  return `v${b.v}.${b.iv}.${b.tag}.${b.ct}`;
}

export function openFromString(encoded: string, key: Buffer, aad?: string): string {
  const [v, iv, tag, ct] = encoded.split(".");
  if (!v || !iv || !tag || ct === undefined) throw new Error("Malformed sealed string");
  return open({ v: Number(v.slice(1)), iv, tag, ct }, key, aad).toString("utf8");
}

function assertKey(key: Buffer): void {
  if (key.length !== KEY_LENGTH) throw new Error("Encryption key must be 32 bytes");
}
