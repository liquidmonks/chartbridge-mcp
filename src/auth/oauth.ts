/**
 * Generic OAuth 2.0 Authorization Code + PKCE primitives (RFC 6749 / RFC 7636), shared by
 * the Epic SMART on FHIR and Google Health adapters. Network calls use an injectable
 * `fetch` so tests run fully offline.
 */
import { z } from "zod";
import type { DynamicClient } from "./dcr.js";
import type { PkcePair } from "./pkce.js";

export type FetchLike = typeof fetch;

/** RFC 7523 §2.1 JWT bearer authorization grant (used by Epic dynamic clients). */
export const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";

export interface AuthorizationUrlParams {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  scopes: readonly string[];
  pkce: PkcePair;
  /** SMART on FHIR requires `aud` = the FHIR base URL. */
  audience?: string;
  extraParams?: Record<string, string>;
}

/** Params that must never be sent (e.g. Google's incremental-auth flag). */
const FORBIDDEN_AUTH_PARAMS = new Set(["include_granted_scopes"]);

export function buildAuthorizationUrl(p: AuthorizationUrlParams): string {
  const url = new URL(p.authorizationEndpoint);
  const params: Record<string, string> = {
    response_type: "code",
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    scope: p.scopes.join(" "),
    state: p.pkce.state,
    code_challenge: p.pkce.codeChallenge,
    code_challenge_method: p.pkce.codeChallengeMethod,
    ...(p.audience ? { aud: p.audience } : {}),
    ...(p.extraParams ?? {}),
  };
  for (const [k, v] of Object.entries(params)) {
    if (FORBIDDEN_AUTH_PARAMS.has(k)) continue;
    url.searchParams.set(k, v);
  }
  return url.toString();
}

export const TokenResponseSchema = z
  .object({
    access_token: z.string().min(1),
    token_type: z.string().min(1),
    expires_in: z.coerce.number().int().positive().optional(),
    refresh_token: z.string().min(1).optional(),
    scope: z.string().optional(),
    id_token: z.string().optional(),
    /** SMART on FHIR launch context: the authorized patient's FHIR ID. */
    patient: z.string().optional(),
  })
  .passthrough();

export type TokenResponse = z.infer<typeof TokenResponseSchema>;

export interface StoredTokenSet {
  accessToken: string;
  refreshToken?: string;
  tokenType: string;
  /** Epoch milliseconds. */
  expiresAt?: number;
  grantedScopes: string[];
  patientId?: string;
  obtainedAt: number;
  /** Token endpoint used for refresh (discovered at login). */
  tokenEndpoint?: string;
  /**
   * Epic Dynamic Client Registration credentials (see dcr.ts). When present, expired access
   * tokens are renewed with the JWT bearer grant instead of a refresh token. Vault-only.
   */
  dynamicClient?: DynamicClient;
}

export function toStoredTokenSet(
  res: TokenResponse,
  requestedScopes: readonly string[],
  now = Date.now(),
  previous?: StoredTokenSet,
): StoredTokenSet {
  // Per RFC 6749 §5.1, if `scope` is omitted the granted scope equals the requested scope.
  const granted = res.scope ? res.scope.split(/\s+/).filter(Boolean) : [...requestedScopes];
  return {
    accessToken: res.access_token,
    refreshToken: res.refresh_token ?? previous?.refreshToken,
    tokenType: res.token_type,
    expiresAt: res.expires_in ? now + res.expires_in * 1000 : undefined,
    grantedScopes: granted,
    patientId: res.patient ?? previous?.patientId,
    obtainedAt: now,
    tokenEndpoint: previous?.tokenEndpoint,
    ...(previous?.dynamicClient ? { dynamicClient: previous.dynamicClient } : {}),
  };
}

export interface ScopeCheck {
  granted: string[];
  missing: string[];
  allGranted: boolean;
}

export function verifyGrantedScopes(requested: readonly string[], granted: readonly string[]): ScopeCheck {
  const grantedSet = new Set(granted);
  const missing = requested.filter((s) => !grantedSet.has(s));
  return { granted: [...granted], missing, allGranted: missing.length === 0 };
}

export function isExpired(tokens: StoredTokenSet, now = Date.now(), skewMs = 60_000): boolean {
  return tokens.expiresAt !== undefined && tokens.expiresAt - skewMs <= now;
}

export class OAuthError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly oauthError?: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

async function postForm(
  tokenEndpoint: string,
  body: Record<string, string | undefined>,
  fetchImpl: FetchLike,
): Promise<TokenResponse> {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) if (v !== undefined) form.set(k, v);
  const res = await fetchImpl(tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form.toString(),
    redirect: "error",
  });
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new OAuthError(`Token endpoint returned non-JSON response (HTTP ${res.status})`, res.status);
  }
  if (!res.ok) {
    const err = (json as { error?: unknown })?.error;
    // Deliberately do NOT include error_description: some servers echo request params.
    throw new OAuthError(
      `Token endpoint rejected the request (HTTP ${res.status}${typeof err === "string" ? `, ${err}` : ""})`,
      res.status,
      typeof err === "string" ? err : undefined,
    );
  }
  const parsed = TokenResponseSchema.safeParse(json);
  if (!parsed.success) throw new OAuthError("Token endpoint returned an unexpected response shape");
  if (parsed.data.token_type.toLowerCase() !== "bearer") {
    throw new OAuthError(`Unsupported token_type: ${parsed.data.token_type}`);
  }
  return parsed.data;
}

export interface ExchangeCodeParams {
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  fetchImpl?: FetchLike;
}

export function exchangeAuthorizationCode(p: ExchangeCodeParams): Promise<TokenResponse> {
  return postForm(
    p.tokenEndpoint,
    {
      grant_type: "authorization_code",
      code: p.code,
      redirect_uri: p.redirectUri,
      client_id: p.clientId,
      client_secret: p.clientSecret,
      code_verifier: p.codeVerifier,
    },
    p.fetchImpl ?? fetch,
  );
}

export interface RefreshParams {
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  refreshToken: string;
  fetchImpl?: FetchLike;
}

export function refreshAccessToken(p: RefreshParams): Promise<TokenResponse> {
  return postForm(
    p.tokenEndpoint,
    {
      grant_type: "refresh_token",
      refresh_token: p.refreshToken,
      client_id: p.clientId,
      client_secret: p.clientSecret,
    },
    p.fetchImpl ?? fetch,
  );
}

export interface JwtBearerParams {
  tokenEndpoint: string;
  /** The dynamic client ID issued by Dynamic Client Registration. */
  clientId: string;
  /** A signed JWT from `buildJwtBearerAssertion` (dcr.ts). */
  assertion: string;
  fetchImpl?: FetchLike;
}

/** RFC 7523 §2.1 token request: trade a self-signed JWT for a new access token. */
export function jwtBearerGrant(p: JwtBearerParams): Promise<TokenResponse> {
  return postForm(
    p.tokenEndpoint,
    { grant_type: JWT_BEARER_GRANT, assertion: p.assertion, client_id: p.clientId },
    p.fetchImpl ?? fetch,
  );
}
