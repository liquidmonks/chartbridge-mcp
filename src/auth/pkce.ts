/**
 * PKCE (RFC 7636) helpers. Only the S256 method is supported; `plain` is never used.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const VERIFIER_CHARSET = /^[A-Za-z0-9\-._~]{43,128}$/;

/** 32 random bytes -> 43-char base64url verifier (high-entropy, RFC 7636 §4.1 compliant). */
export function generateCodeVerifier(byteLength = 32): string {
  if (byteLength < 32 || byteLength > 96) {
    throw new Error("PKCE verifier entropy must be between 32 and 96 bytes");
  }
  return randomBytes(byteLength).toString("base64url");
}

export function isValidCodeVerifier(verifier: string): boolean {
  return VERIFIER_CHARSET.test(verifier);
}

export function codeChallengeS256(verifier: string): string {
  if (!isValidCodeVerifier(verifier)) throw new Error("Invalid PKCE code_verifier");
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

/** Opaque CSRF `state` value, fresh per authorization request. */
export function generateState(byteLength = 24): string {
  return randomBytes(byteLength).toString("base64url");
}

export function statesMatch(expected: string, received: string | null | undefined): boolean {
  if (typeof received !== "string") return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  state: string;
}

export function createPkcePair(): PkcePair {
  const codeVerifier = generateCodeVerifier();
  return {
    codeVerifier,
    codeChallenge: codeChallengeS256(codeVerifier),
    codeChallengeMethod: "S256",
    state: generateState(),
  };
}
