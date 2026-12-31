/**
 * Epic Dynamic Client Registration + JWT bearer grant ("lasting access" for public clients).
 * All data is synthetic; every outbound request goes through the mock fetch.
 */
import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ASSERTION_TTL_SECONDS,
  DCR_SCOPE,
  buildJwtBearerAssertion,
  deviceKeyFromPem,
  generateDeviceKey,
  registerDynamicClient,
  registrationEndpointFor,
  type DynamicClient,
} from "../src/auth/dcr.js";
import {
  ReauthRequiredError,
  accessTokenProvider,
  loginEpic,
  renewAccessToken,
  renewalMode,
} from "../src/auth/flows.js";
import { JWT_BEARER_GRANT, type StoredTokenSet } from "../src/auth/oauth.js";
import { EncryptedFileTokenStore, type ProviderId, type TokenStore } from "../src/auth/token-store.js";
import { redact, redactValue } from "../src/logger.js";
import { FHIR_BASE, epicRoutes, mockFetch } from "./helpers.js";

const TOKEN_ENDPOINT = "https://fhir.example.test/oauth2/token";
const REGISTER_ENDPOINT = "https://fhir.example.test/oauth2/register";
const SOFTWARE_ID = "synthetic-software-id";
const DYNAMIC_ID = "synthetic-dynamic-client-001";

const KEY = generateDeviceKey();

function decode(jwt: string) {
  const [h, c, s] = jwt.split(".");
  return {
    header: JSON.parse(Buffer.from(h!, "base64url").toString()) as Record<string, unknown>,
    claims: JSON.parse(Buffer.from(c!, "base64url").toString()) as Record<string, number | string>,
    signingInput: `${h}.${c}`,
    signature: Buffer.from(s!, "base64url"),
  };
}

class MemoryStore implements TokenStore {
  readonly data = new Map<ProviderId, StoredTokenSet>();
  async get(p: ProviderId) {
    return this.data.get(p);
  }
  async set(p: ProviderId, t: StoredTokenSet) {
    this.data.set(p, t);
  }
  async delete(p: ProviderId) {
    this.data.delete(p);
  }
  async list() {
    return [...this.data.keys()];
  }
}

function dynamicClient(): DynamicClient {
  return { clientId: DYNAMIC_ID, privateKeyPem: KEY.privateKeyPem, kid: KEY.publicJwk.kid, alg: "RS384", registeredAt: 1 };
}

function expiredSession(extra: Partial<StoredTokenSet> = {}): StoredTokenSet {
  return {
    accessToken: "synthetic-old-access",
    tokenType: "Bearer",
    expiresAt: Date.now() - 1000,
    grantedScopes: ["patient/Patient.read"],
    patientId: "synthetic-patient-001",
    obtainedAt: 1,
    tokenEndpoint: TOKEN_ENDPOINT,
    dynamicClient: dynamicClient(),
    ...extra,
  };
}

describe("device key", () => {
  it("is RSA-2048 with a stable thumbprint kid and no private members", () => {
    const jwk = KEY.publicJwk as unknown as Record<string, unknown>;
    expect(jwk.kty).toBe("RSA");
    expect(Buffer.from(KEY.publicJwk.n, "base64url").length).toBe(256);
    for (const priv of ["d", "p", "q", "dp", "dq", "qi"]) expect(jwk).not.toHaveProperty(priv);
    expect(deviceKeyFromPem(KEY.privateKeyPem).publicJwk.kid).toBe(KEY.publicJwk.kid);
    expect(generateDeviceKey().publicJwk.kid).not.toBe(KEY.publicJwk.kid);
  });
});

describe("JWT bearer assertion", () => {
  it("has the claims Epic requires and a valid RS384 signature", () => {
    const jwt = buildJwtBearerAssertion({ ...dynamicClient(), tokenEndpoint: TOKEN_ENDPOINT, nowSeconds: 1_800_000_000 });
    const { header, claims, signingInput, signature } = decode(jwt);
    expect(header).toEqual({ alg: "RS384", typ: "JWT", kid: KEY.publicJwk.kid });
    expect(claims.iss).toBe(DYNAMIC_ID);
    expect(claims.sub).toBe(DYNAMIC_ID);
    expect(claims.aud).toBe(TOKEN_ENDPOINT);
    expect(claims.iat).toBe(1_800_000_000);
    expect(Number(claims.exp) - Number(claims.iat)).toBe(ASSERTION_TTL_SECONDS);
    expect(ASSERTION_TTL_SECONDS).toBeLessThanOrEqual(300);
    expect(typeof claims.jti).toBe("string");
    const pub = createPublicKey({ key: KEY.publicJwk as unknown as JsonWebKey, format: "jwk" });
    expect(verify("sha384", Buffer.from(signingInput), pub, signature)).toBe(true);
  });

  it("uses a fresh jti every time", () => {
    const a = decode(buildJwtBearerAssertion({ ...dynamicClient(), tokenEndpoint: TOKEN_ENDPOINT })).claims.jti;
    const b = decode(buildJwtBearerAssertion({ ...dynamicClient(), tokenEndpoint: TOKEN_ENDPOINT })).claims.jti;
    expect(a).not.toBe(b);
  });
});

describe("registrationEndpointFor", () => {
  it("prefers an advertised registration_endpoint, else derives it from the token endpoint", () => {
    expect(registrationEndpointFor({ token_endpoint: TOKEN_ENDPOINT })).toBe(REGISTER_ENDPOINT);
    expect(
      registrationEndpointFor({ token_endpoint: TOKEN_ENDPOINT, registration_endpoint: "https://reg.example.test/r" }),
    ).toBe("https://reg.example.test/r");
  });
});

describe("registerDynamicClient", () => {
  it("POSTs software_id + public JWKS with the initial token and returns client_id", async () => {
    const { fetch, calls } = mockFetch([
      (url) => (url.toString() === REGISTER_ENDPOINT ? { status: 201, json: { client_id: DYNAMIC_ID } } : undefined),
    ]);
    const id = await registerDynamicClient({
      registrationEndpoint: REGISTER_ENDPOINT,
      initialAccessToken: "synthetic-initial-token",
      softwareId: SOFTWARE_ID,
      publicJwk: { ...KEY.publicJwk, d: "MUST-NOT-LEAK" } as typeof KEY.publicJwk,
      fetchImpl: fetch,
    });
    expect(id).toBe(DYNAMIC_ID);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.headers.authorization).toBe("Bearer synthetic-initial-token");
    const body = JSON.parse(calls[0]!.body!) as { software_id: string; jwks: { keys: Record<string, unknown>[] } };
    expect(body.software_id).toBe(SOFTWARE_ID);
    expect(body.jwks.keys).toHaveLength(1);
    expect(body.jwks.keys[0]!.n).toBe(KEY.publicJwk.n);
    expect(calls[0]!.body).not.toContain("MUST-NOT-LEAK");
  });

  it("reports rejection without echoing the response body", async () => {
    const { fetch } = mockFetch([
      () => ({ status: 403, json: { error: "access_denied", error_description: "secret-detail-xyz" } }),
    ]);
    const p = registerDynamicClient({
      registrationEndpoint: REGISTER_ENDPOINT,
      initialAccessToken: "t",
      softwareId: SOFTWARE_ID,
      publicJwk: KEY.publicJwk,
      fetchImpl: fetch,
    });
    await expect(p).rejects.toThrow(/HTTP 403, access_denied/);
    await expect(p).rejects.not.toThrow(/secret-detail-xyz/);
  });

  it("refuses plain-http registration endpoints", async () => {
    await expect(
      registerDynamicClient({
        registrationEndpoint: "http://fhir.example.test/oauth2/register",
        initialAccessToken: "t",
        softwareId: SOFTWARE_ID,
        publicJwk: KEY.publicJwk,
      }),
    ).rejects.toThrow(/https/);
  });
});

describe("renewal with the dynamic client", () => {
  it("renews an expired session with the JWT bearer grant and persists it", async () => {
    const store = new MemoryStore();
    await store.set("epic-fhir", expiredSession());
    const { fetch, calls } = mockFetch([
      (url) =>
        url.toString() === TOKEN_ENDPOINT
          ? { json: { access_token: "synthetic-new-access", token_type: "Bearer", expires_in: 3600 } }
          : undefined,
    ]);
    const token = await accessTokenProvider("epic-fhir", store, { clientId: SOFTWARE_ID }, fetch)();
    expect(token).toBe("synthetic-new-access");
    const form = new URLSearchParams(calls[0]!.body);
    expect(form.get("grant_type")).toBe(JWT_BEARER_GRANT);
    expect(form.get("client_id")).toBe(DYNAMIC_ID);
    expect(decode(form.get("assertion")!).claims.aud).toBe(TOKEN_ENDPOINT);
    const saved = await store.get("epic-fhir");
    expect(saved?.accessToken).toBe("synthetic-new-access");
    expect(saved?.patientId).toBe("synthetic-patient-001");
    expect(saved?.dynamicClient?.clientId).toBe(DYNAMIC_ID);
    expect(renewalMode(saved)).toBe("device-key");
  });

  it("does not call the server while the token is still valid", async () => {
    const store = new MemoryStore();
    await store.set("epic-fhir", expiredSession({ expiresAt: Date.now() + 3_600_000 }));
    const { fetch, calls } = mockFetch([]);
    await expect(accessTokenProvider("epic-fhir", store, { clientId: SOFTWARE_ID }, fetch)()).resolves.toBe(
      "synthetic-old-access",
    );
    expect(calls).toHaveLength(0);
  });

  it("asks the user to sign in again when the approved period has ended", async () => {
    const store = new MemoryStore();
    await store.set("epic-fhir", expiredSession());
    const { fetch } = mockFetch([() => ({ status: 400, json: { error: "invalid_grant" } })]);
    await expect(renewAccessToken("epic-fhir", store, { clientId: SOFTWARE_ID }, fetch)).rejects.toBeInstanceOf(
      ReauthRequiredError,
    );
  });

  it("prefers a refresh token when one exists", () => {
    expect(renewalMode(expiredSession({ refreshToken: "r" }))).toBe("refresh-token");
    expect(renewalMode(expiredSession({ dynamicClient: undefined }))).toBe("none");
    expect(renewalMode(undefined)).toBe("none");
  });
});

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
  });
}

describe("loginEpic with dynamic client registration", () => {
  async function runLogin(scope: string, registerStatus = 201) {
    const store = new MemoryStore();
    const tokenForms: URLSearchParams[] = [];
    const { fetch, calls } = mockFetch([
      ...epicRoutes(),
      (url) =>
        url.toString() === REGISTER_ENDPOINT
          ? { status: registerStatus, json: registerStatus < 300 ? { client_id: DYNAMIC_ID } : { error: "invalid_request" } }
          : undefined,
      (url, init) => {
        if (url.toString() !== TOKEN_ENDPOINT) return undefined;
        const form = new URLSearchParams(init.body as string);
        tokenForms.push(form);
        return form.get("grant_type") === "authorization_code"
          ? {
              json: {
                access_token: "synthetic-initial-token",
                token_type: "Bearer",
                expires_in: 3600,
                scope,
                patient: "synthetic-patient-001",
              },
            }
          : { json: { access_token: "synthetic-dcr-access", token_type: "Bearer", expires_in: 3600 } };
      },
    ]);
    const redirectUri = `http://127.0.0.1:${await freePort()}/callback`;
    const result = await loginEpic(
      { fhirBaseUrl: FHIR_BASE, clientId: SOFTWARE_ID, redirectUri },
      {
        store,
        fetchImpl: fetch,
        timeoutMs: 5000,
        onAuthorizeUrl: (u) => {
          const state = new URL(u).searchParams.get("state")!;
          void globalThis.fetch(`${redirectUri}?code=synthetic-code&state=${encodeURIComponent(state)}`);
        },
      },
    );
    return { result, store, calls, tokenForms };
  }

  it("registers a device key and swaps to a renewable session when Epic grants the DCR scope", async () => {
    const { result, store, calls, tokenForms } = await runLogin(`patient/Patient.read ${DCR_SCOPE}`);
    expect(result.hasDynamicClient).toBe(true);
    expect(result.warnings).toEqual([]);
    const reg = calls.find((c) => c.url === REGISTER_ENDPOINT)!;
    expect(reg.headers.authorization).toBe("Bearer synthetic-initial-token");
    expect(tokenForms.map((f) => f.get("grant_type"))).toEqual(["authorization_code", JWT_BEARER_GRANT]);
    const saved = await store.get("epic-fhir");
    expect(saved?.accessToken).toBe("synthetic-dcr-access");
    expect(saved?.patientId).toBe("synthetic-patient-001");
    expect(saved?.tokenEndpoint).toBe(TOKEN_ENDPOINT);
    expect(saved?.dynamicClient?.clientId).toBe(DYNAMIC_ID);
  });

  it("keeps the plain session and warns when registration is refused", async () => {
    const { result, store } = await runLogin(`patient/Patient.read ${DCR_SCOPE}`, 400);
    expect(result.hasDynamicClient).toBe(false);
    expect(result.warnings.join(" ")).toMatch(/Could not set up lasting access/);
    expect((await store.get("epic-fhir"))?.accessToken).toBe("synthetic-initial-token");
  });

  it("explains how to enable lasting access when the app is not DCR-enabled", async () => {
    const { result, calls } = await runLogin("patient/Patient.read");
    expect(result.hasDynamicClient).toBe(false);
    expect(calls.some((c) => c.url === REGISTER_ENDPOINT)).toBe(false);
    expect(result.warnings.join(" ")).toMatch(/dynamic client registration is not enabled/);
  });
});

describe("storage and logging of the device key", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "chartbridge-dcr-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("round-trips the dynamic client through the encrypted token store", async () => {
    const store = new EncryptedFileTokenStore(dir, Buffer.alloc(32, 3));
    await store.set("epic-fhir", expiredSession());
    const back = await store.get("epic-fhir");
    expect(back?.dynamicClient).toEqual(dynamicClient());
  });

  it("redacts private keys and the dynamic client from logs", () => {
    expect(redact(`key ${KEY.privateKeyPem}`)).not.toContain("BEGIN PRIVATE KEY");
    const out = JSON.stringify(redactValue({ dynamicClient: dynamicClient(), privateKeyPem: KEY.privateKeyPem }));
    expect(out).not.toContain(KEY.privateKeyPem.slice(40, 80));
  });
});
