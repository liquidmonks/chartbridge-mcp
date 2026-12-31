/**
 * Lasting Epic access for a public, local-first client — without refresh tokens.
 *
 * Epic does not issue refresh tokens to public (PKCE, no secret) patient apps. Its supported
 * route is OAuth 2.0 Dynamic Client Registration (RFC 7591) followed by the JWT bearer
 * authorization grant (RFC 7523 §2.1):
 *
 *   1. The normal SMART standalone launch returns a one-time initial access token that carries
 *      the `system/DynamicClient.register` scope (only when the Epic app has
 *      "Can Register Dynamic Clients" enabled).
 *   2. ChartBridge generates an RSA key pair on this machine and registers its PUBLIC half with
 *      Epic (`software_id` = the app's client ID). Epic returns a dynamic client ID bound to the
 *      patient who signed in.
 *   3. Whenever an access token is needed, ChartBridge signs a short-lived JWT (RS384,
 *      iss = sub = dynamic client ID, aud = token endpoint) and exchanges it for a new token,
 *      for as long as the patient's approved access period lasts.
 *
 * The private key never leaves the machine: it is stored only inside the AES-256-GCM token
 * vault and is never logged or returned in tool output.
 *
 * Written from the RFCs and Epic's public OAuth 2.0 documentation; Node's built-in crypto only.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { z } from "zod";
import { assertSecureUrl } from "../adapters/epic-fhir/discovery.js";
import { OAuthError, type FetchLike } from "./oauth.js";

export { JWT_BEARER_GRANT } from "./oauth.js";

/** Scope Epic adds to the initial access token when the app may register dynamic clients. */
export const DCR_SCOPE = "system/DynamicClient.register";

/** Epic rejects assertions whose `exp` is more than 5 minutes out; 4 leaves room for clock skew. */
export const ASSERTION_TTL_SECONDS = 240;

export const DCR_ALG = "RS384" as const;

/** Persisted (inside the encrypted vault) after a successful registration. */
export interface DynamicClient {
  clientId: string;
  /** PKCS#8 PEM. Sensitive: vault-only, never logged. */
  privateKeyPem: string;
  kid: string;
  alg: typeof DCR_ALG;
  registeredAt: number;
}

export const DynamicClientSchema = z.object({
  clientId: z.string().min(1),
  privateKeyPem: z.string().min(1),
  kid: z.string().min(1),
  alg: z.literal(DCR_ALG),
  registeredAt: z.number(),
});

export interface PublicRsaJwk {
  kty: "RSA";
  n: string;
  e: string;
  kid: string;
  alg: typeof DCR_ALG;
  use: "sig";
}

export interface DeviceKey {
  privateKeyPem: string;
  publicJwk: PublicRsaJwk;
}

/** RFC 7638 JWK thumbprint (SHA-256, base64url) over the required RSA members. */
export function rsaJwkThumbprint(n: string, e: string): string {
  return createHash("sha256").update(JSON.stringify({ e, kty: "RSA", n })).digest("base64url");
}

/** Generates a fresh 2048-bit RSA signing key for this install. */
export function generateDeviceKey(): DeviceKey {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return deviceKeyFromPem(privateKey.export({ format: "pem", type: "pkcs8" }).toString());
}

/** Rebuilds the public JWK (public members only) from a stored PKCS#8 private key. */
export function deviceKeyFromPem(privateKeyPem: string): DeviceKey {
  const jwk = createPublicKey(createPrivateKey(privateKeyPem)).export({ format: "jwk" });
  if (jwk.kty !== "RSA" || typeof jwk.n !== "string" || typeof jwk.e !== "string") {
    throw new Error("Device key must be an RSA key");
  }
  return {
    privateKeyPem,
    publicJwk: { kty: "RSA", n: jwk.n, e: jwk.e, kid: rsaJwkThumbprint(jwk.n, jwk.e), alg: DCR_ALG, use: "sig" },
  };
}

/**
 * The registration endpoint. Uses `registration_endpoint` from SMART discovery when present;
 * otherwise Epic's documented sibling of the token endpoint (`…/oauth2/token` → `…/oauth2/register`).
 */
export function registrationEndpointFor(smart: { token_endpoint: string; registration_endpoint?: unknown }): string {
  if (typeof smart.registration_endpoint === "string" && smart.registration_endpoint) {
    return assertSecureUrl(smart.registration_endpoint, "registration_endpoint").toString();
  }
  const token = assertSecureUrl(smart.token_endpoint, "token_endpoint");
  if (!/\/token\/?$/.test(token.pathname)) {
    throw new Error("Cannot derive the dynamic registration endpoint from token_endpoint");
  }
  token.pathname = token.pathname.replace(/\/token\/?$/, "/register");
  token.search = "";
  return token.toString();
}

const RegistrationResponseSchema = z.object({ client_id: z.string().min(1) }).passthrough();

export interface RegisterParams {
  registrationEndpoint: string;
  /** The one-time initial access token from the SMART launch. */
  initialAccessToken: string;
  /** The app's Epic client ID (sent as `software_id`). */
  softwareId: string;
  publicJwk: PublicRsaJwk;
  fetchImpl?: FetchLike;
}

/** Registers this install's public key and returns the dynamic client ID. */
export async function registerDynamicClient(p: RegisterParams): Promise<string> {
  const { kty, n, e, kid, alg, use } = p.publicJwk; // explicit allow-list: public members only
  const res = await (p.fetchImpl ?? fetch)(assertSecureUrl(p.registrationEndpoint, "registration endpoint").toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${p.initialAccessToken}`,
    },
    body: JSON.stringify({ software_id: p.softwareId, jwks: { keys: [{ kty, n, e, kid, alg, use }] } }),
    redirect: "error",
  });
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new OAuthError(`Dynamic client registration returned non-JSON (HTTP ${res.status})`, res.status);
  }
  if (!res.ok) {
    const err = (json as { error?: unknown })?.error;
    throw new OAuthError(
      `Dynamic client registration was rejected (HTTP ${res.status}${typeof err === "string" ? `, ${err}` : ""})`,
      res.status,
      typeof err === "string" ? err : undefined,
    );
  }
  const parsed = RegistrationResponseSchema.safeParse(json);
  if (!parsed.success) throw new OAuthError("Dynamic client registration returned no client_id");
  return parsed.data.client_id;
}

export interface AssertionParams {
  privateKeyPem: string;
  kid: string;
  clientId: string;
  /** Must be the token endpoint exactly as it will be POSTed to. */
  tokenEndpoint: string;
  nowSeconds?: number;
}

/** A single-use RS384 JWT for the JWT bearer grant (iss = sub = dynamic client ID). */
export function buildJwtBearerAssertion(p: AssertionParams): string {
  const now = p.nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = { alg: DCR_ALG, typ: "JWT", kid: p.kid };
  const claims = {
    iss: p.clientId,
    sub: p.clientId,
    aud: p.tokenEndpoint,
    jti: randomUUID(),
    iat: now,
    nbf: now,
    exp: now + ASSERTION_TTL_SECONDS,
  };
  const input = `${b64url(header)}.${b64url(claims)}`;
  const signature = sign("sha384", Buffer.from(input), createPrivateKey(p.privateKeyPem));
  return `${input}.${signature.toString("base64url")}`;
}

function b64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}
