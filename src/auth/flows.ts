/**
 * End-to-end login flows (Authorization Code + PKCE) and access-token providers with
 * automatic refresh. The authorize URL is handed to a callback (printed to stderr by the
 * CLI); ChartBridge never opens browsers or windows on its own.
 */
import type { EpicConfig, GoogleConfig } from "../config.js";
import { discoverSmartConfiguration } from "../adapters/epic-fhir/discovery.js";
import { epicRequestedScopes, isReadOnlyScope, EPIC_READ_SCOPES } from "../adapters/epic-fhir/scopes.js";
import {
  GOOGLE_AUTH_ENDPOINT,
  GOOGLE_HEALTH_READ_SCOPES,
  GOOGLE_TOKEN_ENDPOINT,
} from "../adapters/google-health/scopes.js";
import {
  DCR_ALG,
  DCR_SCOPE,
  buildJwtBearerAssertion,
  generateDeviceKey,
  registerDynamicClient,
  registrationEndpointFor,
  type DynamicClient,
} from "./dcr.js";
import { startCallbackListener } from "./oauth-callback.js";
import {
  OAuthError,
  buildAuthorizationUrl,
  exchangeAuthorizationCode,
  isExpired,
  jwtBearerGrant,
  refreshAccessToken,
  toStoredTokenSet,
  verifyGrantedScopes,
  type FetchLike,
  type ScopeCheck,
  type StoredTokenSet,
} from "./oauth.js";
import { createPkcePair } from "./pkce.js";
import { DEFAULT_PROFILE_ID, normalizeProfileId } from "../profiles.js";
import { parseTokenKey, providerTokenKey, type ProviderId, type TokenStore } from "./token-store.js";

export interface LoginDeps {
  store: TokenStore;
  onAuthorizeUrl: (url: string) => void;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  /** Optional profile id (defaults to "default" / primary). */
  profile?: string;
  /** Optional OAuth login_hint email for Google sign-in. */
  loginHint?: string;
}

export interface LoginResult {
  provider: ProviderId;
  profile: string;
  scopeCheck: ScopeCheck;
  hasRefreshToken: boolean;
  /** True when access can be renewed with an Epic dynamic client (device key) instead of a refresh token. */
  hasDynamicClient: boolean;
  warnings: string[];
}

export async function loginEpic(cfg: EpicConfig, deps: LoginDeps): Promise<LoginResult> {
  const smart = await discoverSmartConfiguration(cfg.fhirBaseUrl, deps.fetchImpl);
  const scopes = epicRequestedScopes(true);
  const pkce = createPkcePair();
  const listener = await startCallbackListener(cfg.redirectUri, pkce.state, { timeoutMs: deps.timeoutMs });
  try {
    deps.onAuthorizeUrl(
      buildAuthorizationUrl({
        authorizationEndpoint: smart.authorization_endpoint,
        clientId: cfg.clientId,
        redirectUri: cfg.redirectUri,
        scopes,
        pkce,
        audience: cfg.fhirBaseUrl,
      }),
    );
    const { code } = await listener.result;
    const res = await exchangeAuthorizationCode({
      tokenEndpoint: smart.token_endpoint,
      clientId: cfg.clientId,
      redirectUri: cfg.redirectUri,
      code,
      codeVerifier: pkce.codeVerifier,
      fetchImpl: deps.fetchImpl,
    });
    const tokens: StoredTokenSet = { ...toStoredTokenSet(res, scopes), tokenEndpoint: smart.token_endpoint };
    if (!tokens.patientId) {
      throw new Error("Token response did not include a patient context (launch/patient). Check the Epic app registration.");
    }
    const warnings: string[] = [];
    const nonReadOnly = tokens.grantedScopes.filter((s) => !isReadOnlyScope(s) && s !== DCR_SCOPE);
    if (nonReadOnly.length) {
      warnings.push(`Server granted non-read scopes that ChartBridge will never use: ${nonReadOnly.join(", ")}`);
    }

    let stored = tokens;
    if (!tokens.refreshToken && tokens.grantedScopes.includes(DCR_SCOPE)) {
      // Epic gives public clients no refresh token; register a device-bound dynamic client so
      // access can be renewed with the JWT bearer grant for the period the patient approved.
      try {
        stored = await registerAndSwap(cfg.clientId, smart, tokens, deps.fetchImpl);
      } catch (err) {
        warnings.push(
          `Could not set up lasting access (dynamic client registration: ${err instanceof Error ? err.message : "failed"}); ` +
            "you will need to re-run login when the token expires.",
        );
      }
    }
    if (!stored.refreshToken && !stored.dynamicClient && !warnings.some((w) => w.startsWith("Could not set up"))) {
      warnings.push(
        "No refresh token issued and dynamic client registration is not enabled for this Epic app; " +
          "you will need to re-run login when the token expires.",
      );
    }
    const profile = normalizeProfileId(deps.profile);
    const tokenKey = providerTokenKey("epic-fhir", profile);
    await deps.store.set(tokenKey, stored);
    return {
      provider: tokenKey,
      profile,
      scopeCheck: verifyGrantedScopes(EPIC_READ_SCOPES, stored.grantedScopes),
      hasRefreshToken: Boolean(stored.refreshToken),
      hasDynamicClient: Boolean(stored.dynamicClient),
      warnings,
    };
  } finally {
    await listener.close();
  }
}

/**
 * Registers this machine's public key as an Epic dynamic client (the initial access token is
 * one-time-use and is spent here), then immediately obtains a fresh access token with the
 * JWT bearer grant. Returns the token set to persist, including the vault-only key.
 */
async function registerAndSwap(
  softwareId: string,
  smart: { token_endpoint: string; registration_endpoint?: unknown },
  initial: StoredTokenSet,
  fetchImpl?: FetchLike,
): Promise<StoredTokenSet> {
  const key = generateDeviceKey();
  const clientId = await registerDynamicClient({
    registrationEndpoint: registrationEndpointFor(smart),
    initialAccessToken: initial.accessToken,
    softwareId,
    publicJwk: key.publicJwk,
    fetchImpl,
  });
  const dynamicClient: DynamicClient = {
    clientId,
    privateKeyPem: key.privateKeyPem,
    kid: key.publicJwk.kid,
    alg: DCR_ALG,
    registeredAt: Date.now(),
  };
  const res = await jwtBearerGrant({
    tokenEndpoint: smart.token_endpoint,
    clientId,
    assertion: buildJwtBearerAssertion({ ...dynamicClient, tokenEndpoint: smart.token_endpoint }),
    fetchImpl,
  });
  return { ...toStoredTokenSet(res, initial.grantedScopes, Date.now(), initial), dynamicClient };
}

export async function loginGoogle(cfg: GoogleConfig, deps: LoginDeps): Promise<LoginResult> {
  const profile = normalizeProfileId(deps.profile);
  const tokenKey = providerTokenKey("google-health", profile);
  const scopes = [...GOOGLE_HEALTH_READ_SCOPES];
  const pkce = createPkcePair();
  const listener = await startCallbackListener(cfg.redirectUri, pkce.state, { timeoutMs: deps.timeoutMs });
  try {
    const extraParams: Record<string, string> = { access_type: "offline", prompt: "consent" };
    if (deps.loginHint) extraParams.login_hint = deps.loginHint;
    deps.onAuthorizeUrl(
      buildAuthorizationUrl({
        authorizationEndpoint: GOOGLE_AUTH_ENDPOINT,
        clientId: cfg.clientId,
        redirectUri: cfg.redirectUri,
        scopes,
        pkce,
        // NOTE: include_granted_scopes is intentionally omitted (legacy Fit scopes cause 403s).
        extraParams,
      }),
    );
    const { code } = await listener.result;
    const res = await exchangeAuthorizationCode({
      tokenEndpoint: GOOGLE_TOKEN_ENDPOINT,
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      redirectUri: cfg.redirectUri,
      code,
      codeVerifier: pkce.codeVerifier,
      fetchImpl: deps.fetchImpl,
    });
    const tokens: StoredTokenSet = { ...toStoredTokenSet(res, scopes), tokenEndpoint: GOOGLE_TOKEN_ENDPOINT };
    await deps.store.set(tokenKey, tokens);
    return {
      provider: tokenKey,
      profile,
      scopeCheck: verifyGrantedScopes(scopes, tokens.grantedScopes),
      hasRefreshToken: Boolean(tokens.refreshToken),
      hasDynamicClient: false,
      warnings: tokens.refreshToken ? [] : ["No refresh token issued; re-run login when the token expires."],
    };
  } finally {
    await listener.close();
  }
}

/**
 * Authorize opt-in Google Calendar access (minimal `calendar.events` scope only) to upsert
 * a private, non-shared "Daily Health Brief" event for Google Home / Nest Hub voice queries.
 */
export async function loginGoogleCalendar(cfg: GoogleConfig, deps: LoginDeps): Promise<LoginResult> {
  const { GOOGLE_CALENDAR_BRIEF_SCOPE } = await import("../calendar/brief.js");
  const profile = normalizeProfileId(deps.profile);
  const tokenKey = providerTokenKey("google-calendar", profile);
  const scopes = [GOOGLE_CALENDAR_BRIEF_SCOPE];
  const pkce = createPkcePair();
  const listener = await startCallbackListener(cfg.redirectUri, pkce.state, { timeoutMs: deps.timeoutMs });
  try {
    const extraParams: Record<string, string> = { access_type: "offline", prompt: "consent" };
    if (deps.loginHint) extraParams.login_hint = deps.loginHint;
    deps.onAuthorizeUrl(
      buildAuthorizationUrl({
        authorizationEndpoint: GOOGLE_AUTH_ENDPOINT,
        clientId: cfg.clientId,
        redirectUri: cfg.redirectUri,
        scopes,
        pkce,
        extraParams,
      }),
    );
    const { code } = await listener.result;
    const res = await exchangeAuthorizationCode({
      tokenEndpoint: GOOGLE_TOKEN_ENDPOINT,
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      redirectUri: cfg.redirectUri,
      code,
      codeVerifier: pkce.codeVerifier,
      fetchImpl: deps.fetchImpl,
    });
    const tokens: StoredTokenSet = { ...toStoredTokenSet(res, scopes), tokenEndpoint: GOOGLE_TOKEN_ENDPOINT };
    await deps.store.set(tokenKey, tokens);
    return {
      provider: tokenKey,
      profile,
      scopeCheck: verifyGrantedScopes(scopes, tokens.grantedScopes),
      hasRefreshToken: Boolean(tokens.refreshToken),
      hasDynamicClient: false,
      warnings: tokens.refreshToken ? [] : ["No refresh token issued; re-run login when the token expires."],
    };
  } finally {
    await listener.close();
  }
}

export class ReauthRequiredError extends Error {
  constructor(provider: ProviderId) {
    const { provider: base, profile } = parseTokenKey(provider);
    const cliSource = base === "epic-fhir" ? "epic" : base === "google-calendar" ? "calendar" : "google";
    const profileFlag = profile !== DEFAULT_PROFILE_ID ? ` --profile ${profile}` : "";
    super(`Stored ${provider} session has expired. Run: chartbridge-mcp auth ${cliSource}${profileFlag}`);
    this.name = "ReauthRequiredError";
  }
}

/**
 * Returns a function yielding a valid access token, renewing (and persisting) when needed:
 * with the refresh token if there is one, otherwise with the Epic dynamic client's JWT bearer
 * grant. When the server refuses renewal (e.g. the patient's approved access period ended),
 * the caller is told to sign in again.
 */
export function accessTokenProvider(
  provider: ProviderId,
  store: TokenStore,
  client: { clientId: string; clientSecret?: string },
  fetchImpl?: FetchLike,
): () => Promise<string> {
  return async () => {
    const current = await store.get(provider);
    if (!current) throw new ReauthRequiredError(provider);
    if (!isExpired(current)) return current.accessToken;
    return renewAccessToken(provider, store, client, fetchImpl);
  };
}

/** How a stored session can be renewed without the user signing in again. */
export function renewalMode(tokens: StoredTokenSet | undefined): "refresh-token" | "device-key" | "none" {
  if (tokens?.refreshToken) return "refresh-token";
  if (tokens?.dynamicClient) return "device-key";
  return "none";
}

/**
 * Renews the stored access token now (regardless of expiry) and persists the result. Used by
 * {@link accessTokenProvider} and by `chartbridge-mcp renew` to confirm lasting access works.
 */
export async function renewAccessToken(
  provider: ProviderId,
  store: TokenStore,
  client: { clientId: string; clientSecret?: string },
  fetchImpl?: FetchLike,
): Promise<string> {
  const current = await store.get(provider);
  if (!current?.tokenEndpoint) throw new ReauthRequiredError(provider);
  let res;
  try {
    if (current.refreshToken) {
      res = await refreshAccessToken({
        tokenEndpoint: current.tokenEndpoint,
        clientId: client.clientId,
        clientSecret: client.clientSecret,
        refreshToken: current.refreshToken,
        fetchImpl,
      });
    } else if (current.dynamicClient) {
      res = await jwtBearerGrant({
        tokenEndpoint: current.tokenEndpoint,
        clientId: current.dynamicClient.clientId,
        assertion: buildJwtBearerAssertion({ ...current.dynamicClient, tokenEndpoint: current.tokenEndpoint }),
        fetchImpl,
      });
    } else {
      throw new ReauthRequiredError(provider);
    }
  } catch (err) {
    if (err instanceof OAuthError && err.status !== undefined && err.status >= 400 && err.status < 500) {
      throw new ReauthRequiredError(provider);
    }
    throw err;
  }
  const next = toStoredTokenSet(res, current.grantedScopes, Date.now(), current);
  await store.set(provider, next);
  return next.accessToken;
}
