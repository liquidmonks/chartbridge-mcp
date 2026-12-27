/**
 * Google Sign-In (OIDC Authorization Code + PKCE) for the ChartBridge web dashboard.
 *
 * - Strictly minimal scopes: `openid email profile` (non-sensitive sign-in only; never requests
 *   Google Health scopes here).
 * - Email allowlist enforced server-side (`email_verified === true` AND lowercase email match).
 * - Stateless HMAC-SHA256 signed cookies (`cb_oauth_tx` for 10-minute PKCE/state transaction,
 *   `cb_session` v2 for 30-day authenticated browser sessions).
 * - Zero external dependencies; uses only allowlisted `accounts.google.com` & `oauth2.googleapis.com`.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { GOOGLE_AUTH_ENDPOINT, GOOGLE_TOKEN_ENDPOINT } from "../adapters/google-health/scopes.js";
import { buildAuthorizationUrl, type FetchLike } from "./oauth.js";
import { createPkcePair, statesMatch } from "./pkce.js";

export const WEB_SIGNIN_SCOPES = ["openid", "email", "profile"] as const;
export const OAUTH_TX_COOKIE = "cb_oauth_tx";
export const SESSION_COOKIE = "cb_session";
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 3600;
const OAUTH_TX_MAX_AGE_SECONDS = 10 * 60;

export interface WebGoogleAuthConfig {
  clientId: string;
  clientSecret: string;
  /** Lowercase normalized allowlist of Google account emails permitted to view the web dashboard. */
  allowedEmails: string[];
  /** Explicit callback URL override; defaults to `${publicBaseUrl}/auth/google/callback`. */
  redirectUri?: string;
}

export interface WebSessionPayload {
  email: string;
  iat: number;
  exp: number;
}

interface OAuthTxPayload {
  state: string;
  codeVerifier: string;
  exp: number;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function hmacSign(secret: string, purpose: string, data: string): string {
  return createHmac("sha256", secret).update(`${purpose}:${data}`).digest("base64url");
}

function sealSignedPayload(secret: string, purpose: string, payload: unknown): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = hmacSign(secret, purpose, body);
  return `v2.${body}.${sig}`;
}

function verifySignedPayload<T>(secret: string, purpose: string, token: string): T | undefined {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v2") return undefined;
  const [, body, sig] = parts as [string, string, string];
  const expected = hmacSign(secret, purpose, body);
  if (!safeEqual(sig, expected)) return undefined;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return undefined;
  }
}

/** Create a 30-day HMAC-signed browser session cookie value bound to an allowlisted Google email. */
export function createEmailSessionCookieValue(signingSecret: string, email: string, nowMs = Date.now()): string {
  const iat = Math.floor(nowMs / 1000);
  const payload: WebSessionPayload = {
    email: email.trim().toLowerCase(),
    iat,
    exp: iat + SESSION_MAX_AGE_SECONDS,
  };
  return sealSignedPayload(signingSecret, "chartbridge-web-session-v2", payload);
}

/** Verify a v2 email-bound session cookie, enforcing signature, expiration, and current allowlist. */
export function verifyEmailSessionCookieValue(
  signingSecret: string,
  cookieValue: string,
  allowedEmails: readonly string[],
  nowMs = Date.now(),
): WebSessionPayload | undefined {
  const payload = verifySignedPayload<WebSessionPayload>(signingSecret, "chartbridge-web-session-v2", cookieValue);
  if (!payload || typeof payload.email !== "string" || typeof payload.exp !== "number") return undefined;
  if (Math.floor(nowMs / 1000) >= payload.exp) return undefined;
  const normEmail = payload.email.trim().toLowerCase();
  if (!allowedEmails.includes(normEmail)) return undefined;
  return { ...payload, email: normEmail };
}

/** Begin a Google Sign-In browser redirect: returns the authorize URL and the Set-Cookie header value. */
export function beginWebGoogleSignIn(
  cfg: WebGoogleAuthConfig,
  redirectUri: string,
  signingSecret: string,
  isHttps: boolean,
  nowMs = Date.now(),
): { authorizeUrl: string; txCookieHeader: string } {
  const pkce = createPkcePair();
  const tx: OAuthTxPayload = {
    state: pkce.state,
    codeVerifier: pkce.codeVerifier,
    exp: Math.floor(nowMs / 1000) + OAUTH_TX_MAX_AGE_SECONDS,
  };
  const txVal = sealSignedPayload(signingSecret, "chartbridge-web-oauth-tx", tx);
  const authorizeUrl = buildAuthorizationUrl({
    authorizationEndpoint: GOOGLE_AUTH_ENDPOINT,
    clientId: cfg.clientId,
    redirectUri,
    scopes: [...WEB_SIGNIN_SCOPES],
    pkce,
    extraParams: { prompt: "select_account" },
  });
  // SameSite=Lax is required so browsers include the cookie on the top-level redirect from Google.
  const txCookieHeader = `${OAUTH_TX_COOKIE}=${txVal}; HttpOnly; SameSite=Lax; Path=/auth/google/callback; Max-Age=${OAUTH_TX_MAX_AGE_SECONDS}${isHttps ? "; Secure" : ""}`;
  return { authorizeUrl, txCookieHeader };
}

export function clearOAuthTxCookieHeader(isHttps: boolean): string {
  return `${OAUTH_TX_COOKIE}=; HttpOnly; SameSite=Lax; Path=/auth/google/callback; Max-Age=0${isHttps ? "; Secure" : ""}`;
}

export function buildSessionCookieHeader(value: string, isHttps: boolean): string {
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}${isHttps ? "; Secure" : ""}`;
}

export function clearSessionCookieHeader(isHttps: boolean): string {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${isHttps ? "; Secure" : ""}`;
}

interface GoogleIdTokenClaims {
  iss?: string;
  aud?: string;
  exp?: number;
  email?: string;
  email_verified?: boolean;
}

function decodeJwtPayload(jwt: string): GoogleIdTokenClaims | undefined {
  const parts = jwt.split(".");
  if (parts.length !== 3) return undefined;
  try {
    return JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as GoogleIdTokenClaims;
  } catch {
    return undefined;
  }
}

export type WebGoogleCallbackResult =
  | { ok: true; email: string }
  | { ok: false; status: 400 | 401 | 403; reason: string };

/**
 * Complete the Google Sign-In callback:
 * 1. Verify signed `cb_oauth_tx` cookie and constant-time `state` match.
 * 2. Exchange authorization code + PKCE verifier directly with `oauth2.googleapis.com/token`.
 * 3. Verify `id_token` claims (`iss`, `aud`, `exp`, `email_verified === true`) and email allowlist.
 */
export async function completeWebGoogleSignIn(params: {
  cfg: WebGoogleAuthConfig;
  redirectUri: string;
  signingSecret: string;
  txCookieValue: string | undefined;
  code: string | null;
  state: string | null;
  error: string | null;
  fetchImpl?: FetchLike;
  nowMs?: number;
}): Promise<WebGoogleCallbackResult> {
  const nowMs = params.nowMs ?? Date.now();
  if (params.error) {
    return { ok: false, status: 403, reason: "Google sign-in was cancelled or denied." };
  }
  if (!params.txCookieValue) {
    return { ok: false, status: 400, reason: "Missing or expired sign-in session. Please try signing in again." };
  }
  const tx = verifySignedPayload<OAuthTxPayload>(params.signingSecret, "chartbridge-web-oauth-tx", params.txCookieValue);
  if (!tx || Math.floor(nowMs / 1000) >= tx.exp) {
    return { ok: false, status: 400, reason: "Sign-in request expired. Please try signing in again." };
  }
  if (!statesMatch(tx.state, params.state)) {
    return { ok: false, status: 400, reason: "OAuth state mismatch. Please restart sign-in." };
  }
  if (!params.code) {
    return { ok: false, status: 400, reason: "Missing authorization code from Google." };
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: params.cfg.clientId,
    client_secret: params.cfg.clientSecret,
    redirect_uri: params.redirectUri,
    code: params.code,
    code_verifier: tx.codeVerifier,
  });

  const doFetch = params.fetchImpl ?? fetch;
  const res = await doFetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
  });
  if (!res.ok) {
    return { ok: false, status: 401, reason: "Google sign-in code exchange failed. Please try again." };
  }
  const tokenJson = (await res.json()) as { id_token?: unknown };
  if (typeof tokenJson.id_token !== "string") {
    return { ok: false, status: 401, reason: "Google did not return an identity token." };
  }

  const claims = decodeJwtPayload(tokenJson.id_token);
  const validIssuer = claims?.iss === "https://accounts.google.com" || claims?.iss === "accounts.google.com";
  const validAudience = claims?.aud === params.cfg.clientId;
  const notExpired = typeof claims?.exp === "number" && Math.floor(nowMs / 1000) < claims.exp;
  const email = typeof claims?.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!validIssuer || !validAudience || !notExpired || claims?.email_verified !== true || !email) {
    return { ok: false, status: 401, reason: "Unable to verify Google account identity." };
  }

  if (!params.cfg.allowedEmails.includes(email)) {
    return {
      ok: false,
      status: 403,
      reason: "This Google account is not authorized to access this ChartBridge dashboard.",
    };
  }

  return { ok: true, email };
}

/** Parse comma-separated `CHARTBRIDGE_WEB_ALLOWED_EMAILS` into a deduplicated lowercase list. */
export function parseAllowedEmails(raw?: string): string[] {
  if (!raw) return [];
  const out = new Set<string>();
  for (const part of raw.split(",")) {
    const email = part.trim().toLowerCase();
    if (!email) continue;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`Invalid email in CHARTBRIDGE_WEB_ALLOWED_EMAILS: "${part.trim()}"`);
    }
    out.add(email);
  }
  return [...out];
}
