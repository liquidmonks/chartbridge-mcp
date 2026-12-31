import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  beginWebGoogleSignIn,
  completeWebGoogleSignIn,
  createEmailSessionCookieValue,
  parseAllowedEmails,
  verifyEmailSessionCookieValue,
  type WebGoogleAuthConfig,
} from "../src/auth/web-auth.js";
import type { FetchLike } from "../src/auth/oauth.js";
import { createLogger } from "../src/logger.js";
import { startHttp } from "../src/mcp/server.js";
import type { HealthCache } from "../src/storage/db.js";
import { TEST_NOW } from "./helpers.js";
import { seededCache } from "./seed.js";

function makeFakeIdToken(claims: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${header}.${payload}.fake-sig`;
}

function extractCookiePair(setCookies: string[], name: string): string | undefined {
  for (const h of setCookies) {
    const pair = h.split(";")[0]?.trim();
    if (pair?.startsWith(`${name}=`)) return pair;
  }
  return undefined;
}

describe("web Google Sign-In helpers", () => {
  it("parses, normalizes, deduplicates, and validates allowed emails", () => {
    expect(parseAllowedEmails(undefined)).toEqual([]);
    expect(parseAllowedEmails("  Alice@Example.com, bob@example.com , ALICE@example.com ")).toEqual([
      "alice@example.com",
      "bob@example.com",
    ]);
    expect(() => parseAllowedEmails("not-an-email")).toThrow(/Invalid email/);
  });

  it("seals and verifies v2 email session cookies against expiry, tampering, and allowlist", () => {
    const secret = "unit-test-signing-secret";
    const now = 1_800_000_000_000;
    const cookie = createEmailSessionCookieValue(secret, "Alice@Example.com", now);

    const ok = verifyEmailSessionCookieValue(secret, cookie, ["alice@example.com"], now + 1000);
    expect(ok?.email).toBe("alice@example.com");

    // Removed from allowlist -> rejected immediately
    expect(verifyEmailSessionCookieValue(secret, cookie, ["bob@example.com"], now + 1000)).toBeUndefined();

    // Tampered signature -> rejected
    const tampered = `${cookie.slice(0, -1)}${cookie.endsWith("A") ? "B" : "A"}`;
    expect(verifyEmailSessionCookieValue(secret, tampered, ["alice@example.com"], now + 1000)).toBeUndefined();

    // Expired (31 days later) -> rejected
    expect(verifyEmailSessionCookieValue(secret, cookie, ["alice@example.com"], now + 31 * 86_400_000)).toBeUndefined();
  });

  it("enforces state, PKCE, id_token claims, and allowlist during callback completion", async () => {
    const secret = "unit-test-signing-secret";
    const cfg: WebGoogleAuthConfig = {
      clientId: "web-client-id.apps.googleusercontent.com",
      clientSecret: "web-client-secret",
      allowedEmails: ["alice@example.com"],
    };
    const redirectUri = "https://chartbridge.example.test/auth/google/callback";
    const now = 1_800_000_000_000;
    const { authorizeUrl, txCookieHeader } = beginWebGoogleSignIn(cfg, redirectUri, secret, true, now);
    const parsedUrl = new URL(authorizeUrl);
    const state = parsedUrl.searchParams.get("state");
    expect(parsedUrl.origin).toBe("https://accounts.google.com");
    expect(parsedUrl.searchParams.get("scope")).toBe("openid email profile");
    expect(parsedUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(txCookieHeader).toContain("HttpOnly");
    expect(txCookieHeader).toContain("Secure");

    const txVal = txCookieHeader.split(";")[0]!.slice("cb_oauth_tx=".length);

    // State mismatch -> 400
    const badState = await completeWebGoogleSignIn({
      cfg,
      redirectUri,
      signingSecret: secret,
      txCookieValue: txVal,
      code: "abc",
      state: "wrong-state",
      error: null,
      nowMs: now + 1000,
    });
    expect(badState).toMatchObject({ ok: false, status: 400 });

    // Expired transaction -> 400
    const expiredTx = await completeWebGoogleSignIn({
      cfg,
      redirectUri,
      signingSecret: secret,
      txCookieValue: txVal,
      code: "abc",
      state,
      error: null,
      nowMs: now + 11 * 60_000,
    });
    expect(expiredTx).toMatchObject({ ok: false, status: 400 });

    // Unverified email -> 401
    const unverifiedFetch: FetchLike = async () =>
      new Response(
        JSON.stringify({
          id_token: makeFakeIdToken({
            iss: "https://accounts.google.com",
            aud: cfg.clientId,
            exp: Math.floor(now / 1000) + 3600,
            email: "alice@example.com",
            email_verified: false,
          }),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    const unverified = await completeWebGoogleSignIn({
      cfg,
      redirectUri,
      signingSecret: secret,
      txCookieValue: txVal,
      code: "abc",
      state,
      error: null,
      fetchImpl: unverifiedFetch,
      nowMs: now + 1000,
    });
    expect(unverified).toMatchObject({ ok: false, status: 401 });
  });
});

describe("HTTP Google Sign-In flow (CB-004)", () => {
  let cache: HealthCache;
  let server: Server;
  let base: string;
  const silent = createLogger("error", () => undefined);
  const authToken = "cb-test-bearer-secret-987654";
  const webCfg: WebGoogleAuthConfig = {
    clientId: "test-web-client.apps.googleusercontent.com",
    clientSecret: "test-web-secret",
    allowedEmails: ["owner@example.com", "family@example.com"],
  };

  let mockEmail = "owner@example.com";
  const mockWebAuthFetch: FetchLike = async (_url, init) => {
    const body = String(init?.body ?? "");
    expect(body).toContain("grant_type=authorization_code");
    expect(body).toContain("code_verifier=");
    const idToken = makeFakeIdToken({
      iss: "https://accounts.google.com",
      aud: webCfg.clientId,
      exp: Math.floor(Date.now() / 1000) + 3600,
      email: mockEmail,
      email_verified: true,
    });
    return new Response(JSON.stringify({ access_token: "unused", id_token: idToken }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  beforeAll(async () => {
    cache = await seededCache();
    server = await startHttp({ reader: cache, now: () => TEST_NOW }, silent, {
      host: "127.0.0.1",
      port: 0,
      authToken,
      webGoogleAuth: webCfg,
      webAuthFetch: mockWebAuthFetch,
    });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
    cache.close();
  });

  it("renders Sign in with Google button and collapsible token fallback on unauthenticated /", async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Sign in with Google");
    expect(html).toContain('href="/auth/google"');
    expect(html).toContain("Or unlock with private access token");
    expect(html).toContain("Unlock Health Hub");
    expect((await fetch(`${base}/api/overview`)).status).toBe(401);
  });

  it("completes Google Sign-In for an allowlisted email, unlocks dashboard + Sign Out, and logs out cleanly", async () => {
    mockEmail = "owner@example.com";

    // 1. Start Google Sign-In
    const startRes = await fetch(`${base}/auth/google`, { redirect: "manual" });
    expect(startRes.status).toBe(302);
    const location = startRes.headers.get("location") ?? "";
    expect(location.startsWith("https://accounts.google.com/o/oauth2/v2/auth?")).toBe(true);
    const authUrl = new URL(location);
    const state = authUrl.searchParams.get("state")!;
    expect(state).toBeTruthy();
    expect(authUrl.searchParams.get("scope")).toBe("openid email profile");
    expect(authUrl.searchParams.get("redirect_uri")).toBe(`${base}/auth/google/callback`);

    const startCookies = startRes.headers.getSetCookie();
    const txPair = extractCookiePair(startCookies, "cb_oauth_tx");
    expect(txPair).toBeTruthy();

    // 2. Callback with matching state + tx cookie
    const cbRes = await fetch(
      `${base}/auth/google/callback?code=fake-code&state=${encodeURIComponent(state)}`,
      { redirect: "manual", headers: { Cookie: txPair! } },
    );
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get("location")).toBe("/");

    const cbCookies = cbRes.headers.getSetCookie();
    const sessionPair = extractCookiePair(cbCookies, "cb_session");
    expect(sessionPair).toBeTruthy();
    expect(cbCookies.some((c) => c.startsWith("cb_oauth_tx=;") && c.includes("Max-Age=0"))).toBe(true);
    expect(cbCookies.some((c) => c.startsWith("cb_session=v2.") && c.includes("HttpOnly"))).toBe(true);

    // 3. Authenticated dashboard renders Sign Out button and unlocks /api/overview
    const dashRes = await fetch(`${base}/`, { headers: { Cookie: sessionPair! } });
    expect(dashRes.status).toBe(200);
    const dashHtml = await dashRes.text();
    expect(dashHtml).toContain('id="btn-logout"');
    expect(dashHtml).toContain("Sign Out");

    const overviewRes = await fetch(`${base}/api/overview`, { headers: { Cookie: sessionPair! } });
    expect(overviewRes.status).toBe(200);

    // 4. POST /api/logout clears session cookie
    const logoutRes = await fetch(`${base}/api/logout`, { method: "POST", headers: { Cookie: sessionPair! } });
    expect(logoutRes.status).toBe(200);
    const logoutCookies = logoutRes.headers.getSetCookie();
    expect(logoutCookies.some((c) => c.startsWith("cb_session=;") && c.includes("Max-Age=0"))).toBe(true);
  });

  it("rejects non-allowlisted Google accounts with 403 and sets no session cookie", async () => {
    mockEmail = "stranger@example.com";

    const startRes = await fetch(`${base}/auth/google`, { redirect: "manual" });
    const state = new URL(startRes.headers.get("location")!).searchParams.get("state")!;
    const txPair = extractCookiePair(startRes.headers.getSetCookie(), "cb_oauth_tx")!;

    const cbRes = await fetch(
      `${base}/auth/google/callback?code=fake-code&state=${encodeURIComponent(state)}`,
      { redirect: "manual", headers: { Cookie: txPair } },
    );
    expect(cbRes.status).toBe(403);
    const html = await cbRes.text();
    expect(html).toContain("not authorized");
    const cbCookies = cbRes.headers.getSetCookie();
    expect(cbCookies.some((c) => c.startsWith("cb_session=v2."))).toBe(false);
  });

  it("rejects callback with missing transaction cookie or mismatched state with 400", async () => {
    const missingTx = await fetch(`${base}/auth/google/callback?code=fake&state=abc`, { redirect: "manual" });
    expect(missingTx.status).toBe(400);

    const startRes = await fetch(`${base}/auth/google`, { redirect: "manual" });
    const txPair = extractCookiePair(startRes.headers.getSetCookie(), "cb_oauth_tx")!;
    const badState = await fetch(`${base}/auth/google/callback?code=fake&state=tampered`, {
      redirect: "manual",
      headers: { Cookie: txPair },
    });
    expect(badState.status).toBe(400);
  });

  it("keeps Bearer token and /mcp/<token> capability URLs working alongside Google Sign-In", async () => {
    const bearerRes = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(bearerRes.status).toBe(200);

    const capRes = await fetch(`${base}/mcp/${authToken}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    expect(capRes.status).toBe(200);
  });
});
