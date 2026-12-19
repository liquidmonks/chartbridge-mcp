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
import { startCallbackListener } from "./oauth-callback.js";
import {
  buildAuthorizationUrl,
  exchangeAuthorizationCode,
  isExpired,
  refreshAccessToken,
  toStoredTokenSet,
  verifyGrantedScopes,
  type FetchLike,
  type ScopeCheck,
  type StoredTokenSet,
} from "./oauth.js";
import { createPkcePair } from "./pkce.js";
import type { ProviderId, TokenStore } from "./token-store.js";

export interface LoginDeps {
  store: TokenStore;
  onAuthorizeUrl: (url: string) => void;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export interface LoginResult {
  provider: ProviderId;
  scopeCheck: ScopeCheck;
  hasRefreshToken: boolean;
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
    const nonReadOnly = tokens.grantedScopes.filter((s) => !isReadOnlyScope(s));
    if (nonReadOnly.length) {
      warnings.push(`Server granted non-read scopes that ChartBridge will never use: ${nonReadOnly.join(", ")}`);
    }
    if (!tokens.refreshToken) {
      warnings.push("No refresh token issued (offline_access unavailable); you will need to re-run login when the token expires.");
    }
    await deps.store.set("epic-fhir", tokens);
    return {
      provider: "epic-fhir",
      scopeCheck: verifyGrantedScopes(EPIC_READ_SCOPES, tokens.grantedScopes),
      hasRefreshToken: Boolean(tokens.refreshToken),
      warnings,
    };
  } finally {
    await listener.close();
  }
}

export async function loginGoogle(cfg: GoogleConfig, deps: LoginDeps): Promise<LoginResult> {
  const scopes = [...GOOGLE_HEALTH_READ_SCOPES];
  const pkce = createPkcePair();
  const listener = await startCallbackListener(cfg.redirectUri, pkce.state, { timeoutMs: deps.timeoutMs });
  try {
    deps.onAuthorizeUrl(
      buildAuthorizationUrl({
        authorizationEndpoint: GOOGLE_AUTH_ENDPOINT,
        clientId: cfg.clientId,
        redirectUri: cfg.redirectUri,
        scopes,
        pkce,
        // NOTE: include_granted_scopes is intentionally omitted (legacy Fit scopes cause 403s).
        extraParams: { access_type: "offline", prompt: "consent" },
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
    await deps.store.set("google-health", tokens);
    return {
      provider: "google-health",
      scopeCheck: verifyGrantedScopes(scopes, tokens.grantedScopes),
      hasRefreshToken: Boolean(tokens.refreshToken),
      warnings: tokens.refreshToken ? [] : ["No refresh token issued; re-run login when the token expires."],
    };
  } finally {
    await listener.close();
  }
}

export class ReauthRequiredError extends Error {
  constructor(provider: ProviderId) {
    super(`Stored ${provider} session has expired. Run: chartbridge-mcp auth ${provider === "epic-fhir" ? "epic" : "google"}`);
    this.name = "ReauthRequiredError";
  }
}

/** Returns a function yielding a valid access token, refreshing (and persisting) when needed. */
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
    if (!current.refreshToken || !current.tokenEndpoint) throw new ReauthRequiredError(provider);
    const res = await refreshAccessToken({
      tokenEndpoint: current.tokenEndpoint,
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      refreshToken: current.refreshToken,
      fetchImpl,
    });
    const next = toStoredTokenSet(res, current.grantedScopes, Date.now(), current);
    await store.set(provider, next);
    return next.accessToken;
  };
}
