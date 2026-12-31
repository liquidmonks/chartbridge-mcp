/**
 * Role-based & profile-scoped access control for ChartBridge web logins, APIs, MCP, and Marlow.
 *
 * Supports two privilege tiers across all authentication methods:
 *  - `master` (`allowedProfiles: "*"`): full access to every household profile, cross-profile
 *    Marlow comparisons, MCP endpoint instructions, and the dashboard Accounts & Access manager.
 *  - `scoped` (`allowedProfiles: string[]`): profile-limited individual accounts restricted at
 *    the data-reader chokepoint (`createScopedToolContext`) to only their assigned profile(s).
 *
 * Supports three login mechanisms:
 *  1. Google Sign-In (`CHARTBRIDGE_WEB_PROFILE_ACCESS`, `CHARTBRIDGE_WEB_ALLOWED_EMAILS`, plus
 *     Master-managed email rules stored encrypted in `access-policy.enc`).
 *  2. Username & Password accounts (`scrypt` + 16-byte random salt + constant-time verification,
 *     stored encrypted at rest with AES-256-GCM in `access-policy.enc`).
 *  3. Owner Master Access Token (`CHARTBRIDGE_HTTP_AUTH_TOKEN` via Bearer, `/mcp/<token>`, or login).
 */
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PROFILE_ID, PROFILE_ID_REGEX, normalizeProfileId, type ProfileDefinition } from "../profiles.js";
import type { RecordReader, ToolContext } from "../mcp/tools.js";
import { open, seal, type SealedBox } from "../security/aes-gcm.js";

const POLICY_AAD = "chartbridge-access-policy-v1";
const ACCOUNT_SESSION_PURPOSE = "chartbridge-web-account-session-v2";
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 3600;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;
const SCRYPT_KEYLEN = 64;

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._@-]{1,63}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ProfileScope = "*" | string[];

export interface AuthPrincipal {
  subject: string;
  label?: string;
  role: "master" | "scoped";
  allowedProfiles: ProfileScope;
  method: "token" | "google" | "account";
}

export class ProfileAccessDeniedError extends Error {
  readonly status = 403;
  constructor(profileId?: string) {
    super(
      profileId
        ? `Forbidden: your account does not have access to profile "${profileId}".`
        : "Forbidden: your account does not have access to this profile.",
    );
    this.name = "ProfileAccessDeniedError";
  }
}

export interface EmailAccessRule {
  email: string;
  label?: string;
  role: "master" | "scoped";
  allowedProfiles: ProfileScope;
  source: "env" | "managed";
  lockedMaster?: boolean;
  updatedAt?: string;
}

export interface StoredPasswordAccount {
  username: string;
  label?: string;
  role: "master" | "scoped";
  allowedProfiles: ProfileScope;
  passwordSalt: string;
  passwordHash: string;
  sessionVersion: number;
  createdAt: string;
  updatedAt: string;
}

interface PersistedAccessPolicy {
  version: 1;
  emailRules: Record<
    string,
    {
      label?: string;
      allowedProfiles: ProfileScope;
      updatedAt: string;
    }
  >;
  deletedEnvEmails?: string[];
  accounts: Record<string, StoredPasswordAccount>;
}

interface AccountSessionPayload {
  username: string;
  ver: number;
  iat: number;
  exp: number;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function safeEqualBuf(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function normalizeScope(raw: ProfileScope): { role: "master" | "scoped"; allowedProfiles: ProfileScope } {
  if (raw === "*") {
    return { role: "master", allowedProfiles: "*" };
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("Profile-limited accounts must be assigned at least one profile.");
  }
  const seen = new Set<string>();
  for (const item of raw) {
    const trimmed = item.trim().toLowerCase();
    if (trimmed === "*" || trimmed === "all" || trimmed === "master") {
      return { role: "master", allowedProfiles: "*" };
    }
    if (!PROFILE_ID_REGEX.test(trimmed)) {
      throw new Error(`Invalid profile id "${item}"`);
    }
    seen.add(trimmed);
  }
  if (seen.size === 0) {
    throw new Error("Profile-limited accounts must be assigned at least one profile.");
  }
  return { role: "scoped", allowedProfiles: [...seen] };
}

export function normalizeUsername(raw: string): string {
  const norm = raw.trim().toLowerCase();
  if (!USERNAME_REGEX.test(norm)) {
    throw new Error(
      `Invalid username "${raw.trim()}" (use 2-64 lowercase letters, numbers, dots, hyphens, underscores, or an email)`,
    );
  }
  return norm;
}

export function normalizeEmail(raw: string): string {
  const norm = raw.trim().toLowerCase();
  if (!EMAIL_REGEX.test(norm)) {
    throw new Error(`Invalid email "${raw.trim()}"`);
  }
  return norm;
}

/**
 * Parse `CHARTBRIDGE_WEB_PROFILE_ACCESS` rules, e.g.:
 *   `00postoffice00@gmail.com:*,joeguerrier@gmail.com:*,muffins08242004@gmail.com:dahlia,ariane@example.com:ariane+dahlia`
 * Merged with `CHARTBRIDGE_WEB_ALLOWED_EMAILS` (any email in `ALLOWED_EMAILS` without an explicit
 * rule in `PROFILE_ACCESS` defaults to `"*"` master access for backward compatibility).
 */
export function parseEnvEmailAccessRules(
  allowedEmailsRaw?: string,
  profileAccessRaw?: string,
): Map<string, { role: "master" | "scoped"; allowedProfiles: ProfileScope }> {
  const map = new Map<string, { role: "master" | "scoped"; allowedProfiles: ProfileScope }>();

  if (allowedEmailsRaw) {
    for (const part of allowedEmailsRaw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const email = normalizeEmail(trimmed);
      map.set(email, { role: "master", allowedProfiles: "*" });
    }
  }

  if (profileAccessRaw) {
    for (const entry of profileAccessRaw.split(/[,;]/)) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      const sep = trimmed.indexOf(":");
      const eqSep = sep === -1 ? trimmed.indexOf("=") : sep;
      if (eqSep <= 0) {
        throw new Error(
          `Invalid CHARTBRIDGE_WEB_PROFILE_ACCESS rule "${trimmed}" (expected "email:*" or "email:profile1+profile2")`,
        );
      }
      const email = normalizeEmail(trimmed.slice(0, eqSep));
      const rhs = trimmed.slice(eqSep + 1).trim().toLowerCase();
      if (!rhs) {
        throw new Error(`Missing profile scope for "${email}" in CHARTBRIDGE_WEB_PROFILE_ACCESS`);
      }
      if (rhs === "*" || rhs === "all" || rhs === "master") {
        map.set(email, { role: "master", allowedProfiles: "*" });
      } else {
        const profiles = rhs
          .split(/[+|/]/)
          .map((s) => s.trim())
          .filter(Boolean);
        map.set(email, normalizeScope(profiles));
      }
    }
  }

  return map;
}

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  if (typeof password !== "string" || password.length < 8) {
    throw new Error("Password must be at least 8 characters.");
  }
  if (password.length > 256) {
    throw new Error("Password must be at most 256 characters.");
  }
  const saltBuf = saltHex ? Buffer.from(saltHex, "hex") : randomBytes(16);
  const derived = scryptSync(password, saltBuf, SCRYPT_KEYLEN, SCRYPT_PARAMS);
  return { salt: saltBuf.toString("hex"), hash: derived.toString("hex") };
}

function verifyPassword(password: string, saltHex: string, expectedHashHex: string): boolean {
  if (!password || password.length > 256) return false;
  try {
    const saltBuf = Buffer.from(saltHex, "hex");
    const expectedBuf = Buffer.from(expectedHashHex, "hex");
    if (saltBuf.length === 0 || expectedBuf.length !== SCRYPT_KEYLEN) return false;
    const derived = scryptSync(password, saltBuf, SCRYPT_KEYLEN, SCRYPT_PARAMS);
    return safeEqualBuf(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function createAccountSessionCookieValue(
  signingSecret: string,
  username: string,
  sessionVersion: number,
  nowMs = Date.now(),
): string {
  const iat = Math.floor(nowMs / 1000);
  const payload: AccountSessionPayload = {
    username: username.trim().toLowerCase(),
    ver: sessionVersion,
    iat,
    exp: iat + SESSION_MAX_AGE_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", signingSecret).update(`${ACCOUNT_SESSION_PURPOSE}:${body}`).digest("base64url");
  return `v2.${body}.${sig}`;
}

export function verifyAccountSessionCookieToken(
  signingSecret: string,
  cookieValue: string,
  nowMs = Date.now(),
): AccountSessionPayload | undefined {
  const parts = cookieValue.split(".");
  if (parts.length !== 3 || parts[0] !== "v2") return undefined;
  const [, body, sig] = parts as [string, string, string];
  const expected = createHmac("sha256", signingSecret).update(`${ACCOUNT_SESSION_PURPOSE}:${body}`).digest("base64url");
  if (!safeEqual(sig, expected)) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AccountSessionPayload;
    if (
      !parsed ||
      typeof parsed.username !== "string" ||
      typeof parsed.ver !== "number" ||
      typeof parsed.exp !== "number"
    ) {
      return undefined;
    }
    if (Math.floor(nowMs / 1000) >= parsed.exp) return undefined;
    return { ...parsed, username: parsed.username.trim().toLowerCase() };
  } catch {
    return undefined;
  }
}

export interface AccessControlOptions {
  /** Optional encrypted persistence directory + 32-byte AES-256-GCM vault key. Omit for in-memory tests. */
  dataDir?: string;
  vaultKey?: Buffer;
  /** Initial Google email rules loaded from environment (`CHARTBRIDGE_WEB_ALLOWED_EMAILS` + `CHARTBRIDGE_WEB_PROFILE_ACCESS`). */
  envEmailRules?: Map<string, { role: "master" | "scoped"; allowedProfiles: ProfileScope }>;
  /** Optional bootstrap Master username + password from environment. */
  bootstrapMasterAccount?: { username: string; password: string };
}

export class AccessControlManager {
  private readonly filePath: string | undefined;
  private readonly vaultKey: Buffer | undefined;
  private readonly envEmailRules: Map<string, { role: "master" | "scoped"; allowedProfiles: ProfileScope }>;
  private state: PersistedAccessPolicy;

  constructor(opts: AccessControlOptions = {}) {
    this.envEmailRules = opts.envEmailRules
      ? new Map(opts.envEmailRules)
      : new Map<string, { role: "master" | "scoped"; allowedProfiles: ProfileScope }>();
    if (opts.dataDir && opts.vaultKey) {
      mkdirSync(opts.dataDir, { recursive: true, mode: 0o700 });
      this.filePath = join(opts.dataDir, "access-policy.enc");
      this.vaultKey = opts.vaultKey;
    }
    this.state = this.loadFromDisk();

    if (opts.bootstrapMasterAccount) {
      const uname = normalizeUsername(opts.bootstrapMasterAccount.username);
      if (!this.state.accounts[uname]) {
        const { salt, hash } = hashPassword(opts.bootstrapMasterAccount.password);
        const nowIso = new Date().toISOString();
        this.state.accounts[uname] = {
          username: uname,
          label: "Master Account",
          role: "master",
          allowedProfiles: "*",
          passwordSalt: salt,
          passwordHash: hash,
          sessionVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        this.saveToDisk();
      }
    }
  }

  private emptyState(): PersistedAccessPolicy {
    return { version: 1, emailRules: {}, deletedEnvEmails: [], accounts: {} };
  }

  private loadFromDisk(): PersistedAccessPolicy {
    if (!this.filePath || !this.vaultKey || !existsSync(this.filePath)) {
      return this.emptyState();
    }
    const box = JSON.parse(readFileSync(this.filePath, "utf8")) as SealedBox;
    const plain = open(box, this.vaultKey, POLICY_AAD).toString("utf8");
    const parsed = JSON.parse(plain) as Partial<PersistedAccessPolicy>;
    return {
      version: 1,
      emailRules: parsed.emailRules ?? {},
      deletedEnvEmails: Array.isArray(parsed.deletedEnvEmails) ? parsed.deletedEnvEmails : [],
      accounts: parsed.accounts ?? {},
    };
  }

  private saveToDisk(): void {
    if (!this.filePath || !this.vaultKey) return;
    const box = seal(JSON.stringify(this.state), this.vaultKey, POLICY_AAD);
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(box), { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, this.filePath);
  }

  /** Effective map of all authorized Google Sign-In emails -> scope. */
  getEffectiveEmailRules(): EmailAccessRule[] {
    const deleted = new Set(this.state.deletedEnvEmails ?? []);
    const merged = new Map<string, EmailAccessRule>();

    for (const [email, rule] of this.envEmailRules.entries()) {
      const isEnvMaster = rule.role === "master";
      if (!isEnvMaster && deleted.has(email)) continue;
      merged.set(email, {
        email,
        role: rule.role,
        allowedProfiles: rule.allowedProfiles === "*" ? "*" : [...rule.allowedProfiles],
        source: "env",
        lockedMaster: isEnvMaster,
      });
    }

    for (const [email, managed] of Object.entries(this.state.emailRules)) {
      const existingEnv = this.envEmailRules.get(email);
      // Env-configured master emails stay master so an accidental UI click cannot lock out the owner.
      if (existingEnv?.role === "master") {
        merged.set(email, {
          email,
          label: managed.label,
          role: "master",
          allowedProfiles: "*",
          source: "env",
          lockedMaster: true,
          updatedAt: managed.updatedAt,
        });
        continue;
      }
      const norm = normalizeScope(managed.allowedProfiles);
      merged.set(email, {
        email,
        label: managed.label,
        role: norm.role,
        allowedProfiles: norm.allowedProfiles,
        source: "managed",
        lockedMaster: false,
        updatedAt: managed.updatedAt,
      });
    }

    return [...merged.values()].sort((a, b) => {
      if (a.role !== b.role) return a.role === "master" ? -1 : 1;
      return a.email.localeCompare(b.email);
    });
  }

  listAllowedGoogleEmails(): string[] {
    return this.getEffectiveEmailRules().map((r) => r.email);
  }

  getPrincipalForGoogleEmail(rawEmail: string): AuthPrincipal | undefined {
    const email = rawEmail.trim().toLowerCase();
    const match = this.getEffectiveEmailRules().find((r) => r.email === email);
    if (!match) return undefined;
    return {
      subject: match.email,
      label: match.label,
      role: match.role,
      allowedProfiles: match.allowedProfiles === "*" ? "*" : [...match.allowedProfiles],
      method: "google",
    };
  }

  hasPasswordAccounts(): boolean {
    return Object.keys(this.state.accounts).length > 0;
  }

  hasAnyConfiguredAuth(): boolean {
    return this.hasPasswordAccounts() || this.getEffectiveEmailRules().length > 0;
  }

  authenticateAccount(
    rawUsername: string,
    password: string,
  ): { principal: AuthPrincipal; sessionVersion: number } | undefined {
    const uname = rawUsername.trim().toLowerCase();
    const acc = this.state.accounts[uname];
    if (!acc) return undefined;
    if (!verifyPassword(password, acc.passwordSalt, acc.passwordHash)) return undefined;
    return {
      principal: {
        subject: acc.username,
        label: acc.label,
        role: acc.role,
        allowedProfiles: acc.allowedProfiles === "*" ? "*" : [...acc.allowedProfiles],
        method: "account",
      },
      sessionVersion: acc.sessionVersion,
    };
  }

  getPrincipalForAccountSession(rawUsername: string, sessionVersion: number): AuthPrincipal | undefined {
    const uname = rawUsername.trim().toLowerCase();
    const acc = this.state.accounts[uname];
    if (!acc || acc.sessionVersion !== sessionVersion) return undefined;
    return {
      subject: acc.username,
      label: acc.label,
      role: acc.role,
      allowedProfiles: acc.allowedProfiles === "*" ? "*" : [...acc.allowedProfiles],
      method: "account",
    };
  }

  upsertGoogleEmailRule(params: { email: string; allowedProfiles: ProfileScope; label?: string }): EmailAccessRule {
    const email = normalizeEmail(params.email);
    const envRule = this.envEmailRules.get(email);
    if (envRule?.role === "master" && params.allowedProfiles !== "*") {
      throw new Error(`"${email}" is configured as an environment Master account and cannot be restricted.`);
    }
    const norm = normalizeScope(params.allowedProfiles);
    const nowIso = new Date().toISOString();
    this.state.emailRules[email] = {
      label: params.label?.trim() ? params.label.trim().slice(0, 64) : undefined,
      allowedProfiles: norm.allowedProfiles,
      updatedAt: nowIso,
    };
    if (this.state.deletedEnvEmails) {
      this.state.deletedEnvEmails = this.state.deletedEnvEmails.filter((e) => e !== email);
    }
    this.saveToDisk();
    return this.getEffectiveEmailRules().find((r) => r.email === email)!;
  }

  deleteGoogleEmailRule(rawEmail: string): void {
    const email = normalizeEmail(rawEmail);
    const envRule = this.envEmailRules.get(email);
    if (envRule?.role === "master") {
      throw new Error(`"${email}" is configured as an environment Master account and cannot be deleted here.`);
    }
    delete this.state.emailRules[email];
    if (envRule) {
      const del = new Set(this.state.deletedEnvEmails ?? []);
      del.add(email);
      this.state.deletedEnvEmails = [...del];
    }
    this.saveToDisk();
  }

  upsertPasswordAccount(params: {
    username: string;
    password?: string;
    allowedProfiles: ProfileScope;
    label?: string;
  }): Omit<StoredPasswordAccount, "passwordSalt" | "passwordHash"> {
    const username = normalizeUsername(params.username);
    const norm = normalizeScope(params.allowedProfiles);
    const existing = this.state.accounts[username];
    const nowIso = new Date().toISOString();

    if (!existing && (!params.password || params.password.length === 0)) {
      throw new Error("A password of at least 8 characters is required when creating a new account.");
    }

    let passwordSalt = existing?.passwordSalt ?? "";
    let passwordHash = existing?.passwordHash ?? "";
    let sessionVersion = existing?.sessionVersion ?? 1;

    if (params.password && params.password.length > 0) {
      const hashed = hashPassword(params.password);
      passwordSalt = hashed.salt;
      passwordHash = hashed.hash;
      if (existing) sessionVersion += 1;
    }

    const record: StoredPasswordAccount = {
      username,
      label: params.label?.trim() ? params.label.trim().slice(0, 64) : existing?.label,
      role: norm.role,
      allowedProfiles: norm.allowedProfiles,
      passwordSalt,
      passwordHash,
      sessionVersion,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    this.state.accounts[username] = record;
    this.saveToDisk();
    const { passwordSalt: _s, passwordHash: _h, ...publicSummary } = record;
    return publicSummary;
  }

  deletePasswordAccount(rawUsername: string, actingPrincipalSubject?: string): void {
    const username = normalizeUsername(rawUsername);
    if (actingPrincipalSubject && actingPrincipalSubject.toLowerCase() === username) {
      throw new Error("You cannot delete the account you are currently signed in with.");
    }
    delete this.state.accounts[username];
    this.saveToDisk();
  }

  listPublicAccounts(): Array<Omit<StoredPasswordAccount, "passwordSalt" | "passwordHash">> {
    return Object.values(this.state.accounts)
      .map(({ passwordSalt: _s, passwordHash: _h, ...pub }) => pub)
      .sort((a, b) => {
        if (a.role !== b.role) return a.role === "master" ? -1 : 1;
        return a.username.localeCompare(b.username);
      });
  }
}

export function canAccessProfile(principal: AuthPrincipal, profileId: string): boolean {
  if (principal.allowedProfiles === "*") return true;
  const norm = normalizeProfileId(profileId);
  return principal.allowedProfiles.includes(norm);
}

export function defaultProfileForPrincipal(principal: AuthPrincipal): string {
  if (principal.allowedProfiles === "*") return DEFAULT_PROFILE_ID;
  return principal.allowedProfiles[0] ?? DEFAULT_PROFILE_ID;
}

/**
 * Resolve & authorize a requested profile ID against the caller's `AuthPrincipal`.
 * - Master (`"*"`): preserves `undefined` when omitted (or normalizes when specified).
 * - Scoped (`string[]`): defaults omitted `requestedProfile` to `allowedProfiles[0]`, and throws
 *   `ProfileAccessDeniedError` (`403`) if `requestedProfile` is not in `allowedProfiles`.
 */
export function resolveAuthorizedProfile(
  requestedProfile: string | undefined,
  principal: AuthPrincipal,
): string | undefined {
  if (principal.allowedProfiles === "*") {
    return requestedProfile === undefined ? undefined : normalizeProfileId(requestedProfile);
  }
  if (requestedProfile === undefined || requestedProfile.trim() === "") {
    return defaultProfileForPrincipal(principal);
  }
  const norm = normalizeProfileId(requestedProfile);
  if (!principal.allowedProfiles.includes(norm)) {
    throw new ProfileAccessDeniedError(norm);
  }
  return norm;
}

/**
 * Wrap a `ToolContext` in a hard data-layer profile sandbox so no MCP tool, dashboard endpoint,
 * or Marlow AI tool call can enumerate or read records outside `principal.allowedProfiles`.
 */
export function createScopedToolContext(ctx: ToolContext, principal: AuthPrincipal): ToolContext {
  if (principal.allowedProfiles === "*") return ctx;
  const allowedSet = new Set(principal.allowedProfiles);
  const fallbackProfile = defaultProfileForPrincipal(principal);

  const guardProfile = (profile?: string): string => {
    if (profile === undefined || profile.trim() === "") return fallbackProfile;
    const norm = normalizeProfileId(profile);
    if (!allowedSet.has(norm)) {
      throw new ProfileAccessDeniedError(norm);
    }
    return norm;
  };

  const scopedReader: RecordReader = {
    getAll(profile?: string) {
      return ctx.reader.getAll(guardProfile(profile));
    },
    syncStates(profile?: string) {
      return ctx.reader.syncStates(guardProfile(profile));
    },
    listProfiles() {
      const raw = ctx.reader.listProfiles?.() ?? [];
      return raw.filter((id) => allowedSet.has(id));
    },
  };

  const scopedProfiles: ProfileDefinition[] = (ctx.profiles ?? [])
    .filter((p) => allowedSet.has(p.id))
    .map((p) => ({
      ...p,
      isDefault: p.id === fallbackProfile,
    }));

  // Ensure every allowed profile has a definition entry even if not yet synced
  for (const id of principal.allowedProfiles) {
    if (!scopedProfiles.some((p) => p.id === id)) {
      scopedProfiles.push({
        id,
        label: id === DEFAULT_PROFILE_ID ? "Primary" : id.charAt(0).toUpperCase() + id.slice(1),
        isDefault: id === fallbackProfile,
      });
    }
  }

  return {
    reader: scopedReader,
    profiles: scopedProfiles,
    allowedProfiles: [...principal.allowedProfiles],
    now: ctx.now,
  };
}

/** Simple sliding-window brute-force limiter for `POST /api/login` failed attempts. */
export class LoginRateLimiter {
  private readonly failures = new Map<string, number[]>();
  constructor(
    private readonly maxFailures = 10,
    private readonly windowMs = 5 * 60_000,
  ) {}

  isRateLimited(clientKey: string, nowMs = Date.now()): boolean {
    const arr = this.failures.get(clientKey);
    if (!arr) return false;
    const cutoff = nowMs - this.windowMs;
    const recent = arr.filter((t) => t > cutoff);
    if (recent.length === 0) {
      this.failures.delete(clientKey);
      return false;
    }
    this.failures.set(clientKey, recent);
    return recent.length >= this.maxFailures;
  }

  recordFailure(clientKey: string, nowMs = Date.now()): void {
    const cutoff = nowMs - this.windowMs;
    const recent = (this.failures.get(clientKey) ?? []).filter((t) => t > cutoff);
    recent.push(nowMs);
    this.failures.set(clientKey, recent);
  }

  clear(clientKey: string): void {
    this.failures.delete(clientKey);
  }
}
