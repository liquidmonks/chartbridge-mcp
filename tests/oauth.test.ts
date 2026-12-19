import { describe, expect, it } from "vitest";
import {
  buildAuthorizationUrl,
  exchangeAuthorizationCode,
  isExpired,
  OAuthError,
  refreshAccessToken,
  toStoredTokenSet,
  verifyGrantedScopes,
} from "../src/auth/oauth.js";
import { startCallbackListener, parseLoopbackRedirectUri } from "../src/auth/oauth-callback.js";
import { createPkcePair } from "../src/auth/pkce.js";
import { epicRequestedScopes, EPIC_READ_SCOPES, isReadOnlyScope, readableResources } from "../src/adapters/epic-fhir/scopes.js";
import { GOOGLE_AUTH_ENDPOINT, GOOGLE_HEALTH_READ_SCOPES, isReadOnlyGoogleScope } from "../src/adapters/google-health/scopes.js";
import { mockFetch } from "./helpers.js";

const FAKE_TOKEN = "synthetic-access-token-not-real";

describe("authorization URL", () => {
  it("includes PKCE S256, state, scopes and SMART aud", () => {
    const pkce = createPkcePair();
    const url = new URL(
      buildAuthorizationUrl({
        authorizationEndpoint: "https://fhir.example.test/oauth2/authorize",
        clientId: "synthetic-client-id",
        redirectUri: "http://127.0.0.1:4123/callback",
        scopes: epicRequestedScopes(),
        pkce,
        audience: "https://fhir.example.test/api/FHIR/R4",
      }),
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(pkce.codeChallenge);
    expect(url.searchParams.get("state")).toBe(pkce.state);
    expect(url.searchParams.get("aud")).toBe("https://fhir.example.test/api/FHIR/R4");
    const scopes = url.searchParams.get("scope")!.split(" ");
    expect(scopes).toContain("launch/patient");
    for (const s of EPIC_READ_SCOPES) expect(scopes).toContain(s);
    // Verifier itself must never be in the URL.
    expect(url.toString()).not.toContain(pkce.codeVerifier);
  });

  it("never sends include_granted_scopes (Google)", () => {
    const url = buildAuthorizationUrl({
      authorizationEndpoint: GOOGLE_AUTH_ENDPOINT,
      clientId: "synthetic.apps.googleusercontent.com",
      redirectUri: "http://127.0.0.1:4124/callback",
      scopes: GOOGLE_HEALTH_READ_SCOPES,
      pkce: createPkcePair(),
      extraParams: { include_granted_scopes: "true", access_type: "offline" },
    });
    expect(url).not.toContain("include_granted_scopes");
    expect(url).toContain("access_type=offline");
  });
});

describe("scopes", () => {
  it("requests only read scopes", () => {
    expect(epicRequestedScopes().every(isReadOnlyScope)).toBe(true);
    expect(GOOGLE_HEALTH_READ_SCOPES.every(isReadOnlyGoogleScope)).toBe(true);
    expect(isReadOnlyScope("patient/Observation.write")).toBe(false);
  });

  it("derives readable resources from granted scopes (v1 and v2 syntax)", () => {
    const r = readableResources(["patient/Patient.read", "patient/Condition.rs", "openid"]);
    expect([...r].sort()).toEqual(["Condition", "Patient"]);
  });

  it("reports scopes the user did not grant", () => {
    const check = verifyGrantedScopes(EPIC_READ_SCOPES, ["patient/Patient.read"]);
    expect(check.allGranted).toBe(false);
    expect(check.missing).toContain("patient/DocumentReference.read");
  });
});

describe("token exchange", () => {
  it("exchanges the code with the PKCE verifier and parses patient context", async () => {
    const { fetch, calls } = mockFetch([
      (url) =>
        url.pathname === "/oauth2/token"
          ? {
              json: {
                access_token: FAKE_TOKEN,
                token_type: "Bearer",
                expires_in: 3600,
                scope: "launch/patient patient/Patient.read",
                patient: "synthetic-patient-001",
              },
            }
          : undefined,
    ]);
    const res = await exchangeAuthorizationCode({
      tokenEndpoint: "https://fhir.example.test/oauth2/token",
      clientId: "synthetic-client-id",
      redirectUri: "http://127.0.0.1:4123/callback",
      code: "synthetic-code",
      codeVerifier: "v".repeat(43),
      fetchImpl: fetch,
    });
    const body = new URLSearchParams(calls[0]!.body);
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code_verifier")).toBe("v".repeat(43));
    expect(body.has("client_secret")).toBe(false);

    const stored = toStoredTokenSet(res, epicRequestedScopes(), 1_000);
    expect(stored.patientId).toBe("synthetic-patient-001");
    expect(stored.grantedScopes).toEqual(["launch/patient", "patient/Patient.read"]);
    expect(stored.expiresAt).toBe(1_000 + 3_600_000);
  });

  it("does not leak error_description from failed token responses", async () => {
    const { fetch } = mockFetch([
      () => ({ status: 400, json: { error: "invalid_grant", error_description: "code=secret-value bad" } }),
    ]);
    const err = await refreshAccessToken({
      tokenEndpoint: "https://fhir.example.test/oauth2/token",
      clientId: "x",
      refreshToken: "synthetic-refresh",
      fetchImpl: fetch,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OAuthError);
    expect((err as Error).message).toContain("invalid_grant");
    expect((err as Error).message).not.toContain("secret-value");
  });

  it("rejects non-bearer tokens", async () => {
    const { fetch } = mockFetch([() => ({ json: { access_token: "x", token_type: "mac" } })]);
    await expect(
      exchangeAuthorizationCode({
        tokenEndpoint: "https://fhir.example.test/oauth2/token",
        clientId: "x",
        redirectUri: "http://127.0.0.1:4123/callback",
        code: "c",
        codeVerifier: "v".repeat(43),
        fetchImpl: fetch,
      }),
    ).rejects.toThrow(/token_type/);
  });

  it("detects expiry with clock skew", () => {
    const t = { accessToken: "a", tokenType: "Bearer", grantedScopes: [], obtainedAt: 0, expiresAt: 100_000 };
    expect(isExpired(t, 30_000)).toBe(false);
    expect(isExpired(t, 50_000)).toBe(true);
  });
});

describe("loopback callback listener", () => {
  it("refuses non-loopback or https redirect URIs", () => {
    expect(() => parseLoopbackRedirectUri("http://0.0.0.0:4123/callback")).toThrow(/loopback/);
    expect(() => parseLoopbackRedirectUri("https://127.0.0.1:4123/callback")).toThrow();
    expect(() => parseLoopbackRedirectUri("http://example.com:4123/callback")).toThrow();
    expect(parseLoopbackRedirectUri("http://localhost:4123/callback").host).toBe("127.0.0.1");
  });

  it("resolves the code when state matches", async () => {
    const pkce = createPkcePair();
    const l = await startCallbackListener("http://127.0.0.1:4123/callback", pkce.state, { portOverride: 0 });
    const res = await globalThis.fetch(`http://127.0.0.1:${l.port}/callback?code=synthetic-code&state=${pkce.state}`);
    expect(res.status).toBe(200);
    await expect(l.result).resolves.toEqual({ code: "synthetic-code" });
    await l.close();
  });

  it("rejects on state mismatch (CSRF)", async () => {
    const l = await startCallbackListener("http://127.0.0.1:4123/callback", "expected-state", { portOverride: 0 });
    const res = await globalThis.fetch(`http://127.0.0.1:${l.port}/callback?code=c&state=attacker`);
    expect(res.status).toBe(400);
    await expect(l.result).rejects.toThrow(/state mismatch/);
    await l.close();
  });

  it("times out", async () => {
    const l = await startCallbackListener("http://127.0.0.1:4123/callback", "s", { portOverride: 0, timeoutMs: 50 });
    await expect(l.result).rejects.toThrow(/Timed out/);
    await l.close();
  });
});
