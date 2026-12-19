import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  codeChallengeS256,
  createPkcePair,
  generateCodeVerifier,
  generateState,
  isValidCodeVerifier,
  statesMatch,
} from "../src/auth/pkce.js";

describe("PKCE (RFC 7636)", () => {
  it("generates RFC-compliant verifiers", () => {
    for (let i = 0; i < 50; i++) {
      const v = generateCodeVerifier();
      expect(v.length).toBeGreaterThanOrEqual(43);
      expect(v.length).toBeLessThanOrEqual(128);
      expect(isValidCodeVerifier(v)).toBe(true);
    }
  });

  it("produces unique verifiers and states", () => {
    const verifiers = new Set(Array.from({ length: 100 }, () => generateCodeVerifier()));
    const states = new Set(Array.from({ length: 100 }, () => generateState()));
    expect(verifiers.size).toBe(100);
    expect(states.size).toBe(100);
  });

  it("computes S256 challenge as base64url(sha256(verifier)) without padding", () => {
    const v = generateCodeVerifier();
    const expected = createHash("sha256").update(v).digest("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(codeChallengeS256(v)).toBe(expected);
    expect(codeChallengeS256(v)).not.toMatch(/[=+/]/);
  });

  it("rejects invalid verifiers and weak entropy", () => {
    expect(() => codeChallengeS256("too-short")).toThrow();
    expect(() => codeChallengeS256("a".repeat(43) + " ")).toThrow();
    expect(() => generateCodeVerifier(16)).toThrow();
  });

  it("creates an S256 pair", () => {
    const p = createPkcePair();
    expect(p.codeChallengeMethod).toBe("S256");
    expect(p.codeChallenge).toBe(codeChallengeS256(p.codeVerifier));
  });

  it("compares state values safely", () => {
    expect(statesMatch("abc123", "abc123")).toBe(true);
    expect(statesMatch("abc123", "abc124")).toBe(false);
    expect(statesMatch("abc123", "abc")).toBe(false);
    expect(statesMatch("abc123", null)).toBe(false);
    expect(statesMatch("abc123", undefined)).toBe(false);
  });
});
