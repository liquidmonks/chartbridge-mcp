/**
 * Runtime configuration, loaded exclusively from environment variables (optionally via a
 * local `.env` file that is git-ignored). Nothing here has a hardcoded secret: client IDs,
 * client secrets and endpoints are supplied by the user (bring-your-own OAuth).
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";

import { parseEnvEmailAccessRules, type ProfileScope } from "./auth/access-control.js";
import { parseAllowedEmails, type WebGoogleAuthConfig } from "./auth/web-auth.js";
import { parseConfiguredProfiles, type ProfileDefinition } from "./profiles.js";

const boolish = z
  .enum(["true", "false", "1", "0", "on", "off", "yes", "no"])
  .transform((v) => ["true", "1", "on", "yes"].includes(v));

const optionalUrl = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .pipe(z.url().optional())
  .optional();

const optionalString = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const EnvSchema = z.object({
  CHARTBRIDGE_DATA_DIR: optionalString,
  CHARTBRIDGE_VAULT_KEY: optionalString,
  CHARTBRIDGE_CACHE_TTL_HOURS: z.coerce.number().min(0).max(24 * 3650).default(24),
  CHARTBRIDGE_CACHE_ENCRYPTION: boolish.default(true),
  CHARTBRIDGE_RETAIN_HISTORY: boolish.default(true),
  CHARTBRIDGE_LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  CHARTBRIDGE_HTTP_AUTH_TOKEN: optionalString,
  CHARTBRIDGE_PUBLIC_HOST: optionalString,
  CHARTBRIDGE_AUTO_SYNC_SECONDS: z.coerce.number().int().min(0).max(86400).default(0),
  CHARTBRIDGE_PROFILES: optionalString,
  CHARTBRIDGE_WEB_ALLOWED_EMAILS: optionalString,
  CHARTBRIDGE_WEB_PROFILE_ACCESS: optionalString,
  CHARTBRIDGE_MASTER_USERNAME: optionalString,
  CHARTBRIDGE_MASTER_PASSWORD: optionalString,

  EPIC_FHIR_BASE_URL: optionalUrl,
  EPIC_CLIENT_ID: optionalString,
  EPIC_REDIRECT_URI: optionalUrl.default("http://127.0.0.1:4123/callback"),

  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_REDIRECT_URI: optionalUrl.default("http://127.0.0.1:4124/callback"),

  GOOGLE_WEB_CLIENT_ID: optionalString,
  GOOGLE_WEB_CLIENT_SECRET: optionalString,
  GOOGLE_WEB_REDIRECT_URI: optionalUrl,

  CHARTBRIDGE_CALENDAR_BRIEF_ENABLED: boolish.default(false),
  CHARTBRIDGE_CALENDAR_ID: optionalString,
  CHARTBRIDGE_CALENDAR_TIMEZONE: optionalString,

  GEMINI_API_KEY: optionalString,
  GOOGLE_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  CHARTBRIDGE_ASSISTANT_MODEL: optionalString,
  CHARTBRIDGE_ASSISTANT_LIVE_MODEL: optionalString,
  CHARTBRIDGE_ASSISTANT_VOICE: optionalString,
  CHARTBRIDGE_ASSISTANT_TIMEZONE: optionalString,
});

export interface AssistantConfig {
  geminiApiKey: string | undefined;
  openaiApiKey: string | undefined;
  model: string | undefined;
  liveModel?: string | undefined;
  voice?: string | undefined;
  timeZone: string;
}

export interface CalendarBriefConfig {
  enabled: boolean;
  calendarId: string;
  timeZone: string | undefined;
}

export interface EpicConfig {
  fhirBaseUrl: string;
  clientId: string;
  redirectUri: string;
}

export interface GoogleConfig {
  clientId: string;
  /** Google "Desktop app" OAuth clients issue a client secret that is not truly confidential. */
  clientSecret: string | undefined;
  redirectUri: string;
}

export interface AppConfig {
  dataDir: string;
  vaultKeyPassphrase: string | undefined;
  /** Cache TTL in hours; 0 disables expiration so encrypted history is retained indefinitely. */
  cacheTtlHours: number;
  cacheEncryption: boolean;
  /** When true, Google Health sync merges into local encrypted history instead of deleting older records. */
  retainHistory: boolean;
  logLevel: "debug" | "info" | "warn" | "error";
  httpAuthToken: string | undefined;
  publicHost: string | undefined;
  autoSyncSeconds: number;
  profiles: ProfileDefinition[];
  epic: EpicConfig | undefined;
  google: GoogleConfig | undefined;
  webGoogleAuth: WebGoogleAuthConfig | undefined;
  envEmailAccessRules: Map<string, { role: "master" | "scoped"; allowedProfiles: ProfileScope }>;
  bootstrapMasterAccount: { username: string; password: string } | undefined;
  calendarBrief: CalendarBriefConfig;
  assistant: AssistantConfig;
}

export function defaultDataDir(): string {
  return join(homedir(), ".chartbridge-mcp");
}

/**
 * Load a `.env` file (Node 22 built-in, no dependency). Uses `CHARTBRIDGE_ENV_FILE` when set
 * (useful because AI clients launch servers from unpredictable working directories),
 * otherwise `.env` in the current working directory if present.
 */
export function loadDotEnv(path = process.env.CHARTBRIDGE_ENV_FILE ?? resolve(process.cwd(), ".env")): void {
  if (existsSync(path)) {
    process.loadEnvFile(path);
  } else if (process.env.CHARTBRIDGE_ENV_FILE) {
    throw new Error("CHARTBRIDGE_ENV_FILE points to a file that does not exist");
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid configuration in environment variables: ${fields}`);
  }
  const e = parsed.data;

  const epic =
    e.EPIC_FHIR_BASE_URL && e.EPIC_CLIENT_ID
      ? { fhirBaseUrl: e.EPIC_FHIR_BASE_URL, clientId: e.EPIC_CLIENT_ID, redirectUri: e.EPIC_REDIRECT_URI! }
      : undefined;

  const google = e.GOOGLE_CLIENT_ID
    ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET, redirectUri: e.GOOGLE_REDIRECT_URI! }
    : undefined;

  const envEmailAccessRules = parseEnvEmailAccessRules(
    e.CHARTBRIDGE_WEB_ALLOWED_EMAILS,
    e.CHARTBRIDGE_WEB_PROFILE_ACCESS,
  );
  const allowedEmails = [
    ...new Set([...parseAllowedEmails(e.CHARTBRIDGE_WEB_ALLOWED_EMAILS), ...envEmailAccessRules.keys()]),
  ];
  const webGoogleAuth =
    e.GOOGLE_WEB_CLIENT_ID && e.GOOGLE_WEB_CLIENT_SECRET
      ? {
          clientId: e.GOOGLE_WEB_CLIENT_ID,
          clientSecret: e.GOOGLE_WEB_CLIENT_SECRET,
          allowedEmails,
          redirectUri: e.GOOGLE_WEB_REDIRECT_URI,
        }
      : undefined;

  const bootstrapMasterAccount =
    e.CHARTBRIDGE_MASTER_USERNAME && e.CHARTBRIDGE_MASTER_PASSWORD
      ? { username: e.CHARTBRIDGE_MASTER_USERNAME, password: e.CHARTBRIDGE_MASTER_PASSWORD }
      : undefined;

  return {
    dataDir: e.CHARTBRIDGE_DATA_DIR ? resolve(e.CHARTBRIDGE_DATA_DIR) : defaultDataDir(),
    vaultKeyPassphrase: e.CHARTBRIDGE_VAULT_KEY,
    cacheTtlHours: e.CHARTBRIDGE_CACHE_TTL_HOURS,
    cacheEncryption: e.CHARTBRIDGE_CACHE_ENCRYPTION,
    retainHistory: e.CHARTBRIDGE_RETAIN_HISTORY,
    logLevel: e.CHARTBRIDGE_LOG_LEVEL,
    httpAuthToken: e.CHARTBRIDGE_HTTP_AUTH_TOKEN,
    publicHost: e.CHARTBRIDGE_PUBLIC_HOST?.toLowerCase(),
    autoSyncSeconds: e.CHARTBRIDGE_AUTO_SYNC_SECONDS,
    profiles: parseConfiguredProfiles(e.CHARTBRIDGE_PROFILES),
    epic,
    google,
    webGoogleAuth,
    envEmailAccessRules,
    bootstrapMasterAccount,
    calendarBrief: {
      enabled: e.CHARTBRIDGE_CALENDAR_BRIEF_ENABLED,
      calendarId: e.CHARTBRIDGE_CALENDAR_ID ?? "primary",
      timeZone: e.CHARTBRIDGE_CALENDAR_TIMEZONE,
    },
    assistant: {
      geminiApiKey: e.GEMINI_API_KEY ?? e.GOOGLE_API_KEY,
      openaiApiKey: e.OPENAI_API_KEY,
      model: e.CHARTBRIDGE_ASSISTANT_MODEL,
      liveModel: e.CHARTBRIDGE_ASSISTANT_LIVE_MODEL ?? "gemini-live-1",
      voice: e.CHARTBRIDGE_ASSISTANT_VOICE ?? "Puck",
      timeZone: e.CHARTBRIDGE_ASSISTANT_TIMEZONE ?? e.CHARTBRIDGE_CALENDAR_TIMEZONE ?? "America/Chicago",
    },
  };
}
