#!/usr/bin/env node
/**
 * ChartBridge MCP CLI.
 *
 *   chartbridge-mcp [serve] [--stdio | --http] [--host 127.0.0.1] [--port 3333] [--sync-on-start]
 *   chartbridge-mcp auth epic|google
 *   chartbridge-mcp sync
 *   chartbridge-mcp status
 *   chartbridge-mcp renew epic|google
 *   chartbridge-mcp logout [epic|google|all]
 *
 * stdout is reserved for MCP JSON-RPC in stdio mode; all human-facing output goes to stderr.
 */
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig, loadDotEnv, type AppConfig } from "./config.js";
import { createLogger, type Logger } from "./logger.js";
import { AccessControlManager } from "./auth/access-control.js";
import { accessTokenProvider, loginEpic, loginGoogle, loginGoogleCalendar, renewAccessToken, renewalMode } from "./auth/flows.js";
import {
  EncryptedFileTokenStore,
  parseTokenKey,
  providerTokenKey,
  type BaseProviderId,
} from "./auth/token-store.js";
import { buildDailyHealthBrief, upsertCalendarBriefEvent } from "./calendar/brief.js";
import { DEFAULT_PROFILE_ID, mergeProfiles, normalizeProfileId } from "./profiles.js";
import { resolveVaultKey } from "./security/vault-key.js";
import { HealthCache } from "./storage/db.js";
import { buildAdapters, createCoalescedLiveSyncRunner, syncAll, syncAllGoogleLive, syncGoogleLive } from "./sync/sync.js";
import { startHttp, startStdio, type ProfileStatus } from "./mcp/server.js";

const USAGE = `ChartBridge MCP (by Liquid Monks) — local-first, read-only health records MCP server

Usage:
  chartbridge-mcp [serve] [--stdio | --http] [--host 127.0.0.1] [--port 3333]
                          [--sync-on-start] [--allow-non-loopback]
  chartbridge-mcp dashboard              Open local web dashboard + HTTP MCP endpoint on 127.0.0.1
  chartbridge-mcp auth <epic|google|calendar> [--profile <id>] [--login-hint <email>]
                                         Connect a data source (OAuth 2.0 + PKCE)
  chartbridge-mcp sync [--profile <id>]  Refresh the local encrypted cache (default: all profiles)
  chartbridge-mcp sync-calendar [--profile <id>]
                                         Upsert private Google Calendar Daily Health Brief (opt-in)
  chartbridge-mcp status                 Show configured/connected profiles and last sync
  chartbridge-mcp renew <epic|google|calendar> [--profile <id>]
                                         Renew access now (checks lasting access works)
  chartbridge-mcp logout [epic|google|calendar|all] [--profile <id>]
                                         Delete stored tokens (and cached data)

Not a medical device. Not a HIPAA-covered cloud service. Data stays on this machine.
`;

const say = (msg: string) => process.stderr.write(msg + "\n");

function providerFromArg(arg: string | undefined): BaseProviderId | "all" {
  if (arg === "epic") return "epic-fhir";
  if (arg === "google") return "google-health";
  if (arg === "calendar") return "google-calendar";
  if (arg === "all" || arg === undefined) return "all";
  throw new Error(`Unknown source "${arg}" (expected epic, google, calendar, or all)`);
}

async function syncCalendarBriefs(
  config: AppConfig,
  store: EncryptedFileTokenStore,
  cache: HealthCache,
  requestedProfile?: string,
): Promise<void> {
  if (!config.google) return;
  const keys = (await store.list()).filter((k) => parseTokenKey(k).provider === "google-calendar");
  const targetKeys =
    requestedProfile !== undefined ? keys.filter((k) => parseTokenKey(k).profile === requestedProfile) : keys;
  const profileMap = new Map(config.profiles.map((p) => [p.id, p.label]));
  for (const key of targetKeys) {
    const { profile } = parseTokenKey(key);
    try {
      const brief = buildDailyHealthBrief(cache, {
        profile,
        profileLabel: profileMap.get(profile),
        timeZone: config.calendarBrief.timeZone,
      });
      const res = await upsertCalendarBriefEvent({
        getAccessToken: accessTokenProvider(key, store, config.google),
        calendarId: config.calendarBrief.calendarId,
        brief,
      });
      const tag = profile === DEFAULT_PROFILE_ID ? "google-calendar" : `google-calendar [${profile}]`;
      say(`${tag}: ${res.action} private daily brief for ${brief.dateYmd}`);
    } catch (err) {
      const tag = profile === DEFAULT_PROFILE_ID ? "google-calendar" : `google-calendar [${profile}]`;
      say(`${tag}: failed — ${err instanceof Error ? err.message : "unknown error"}`);
    }
  }
}

function openContext(config: AppConfig) {
  const key = resolveVaultKey(config.dataDir, config.vaultKeyPassphrase);
  const store = new EncryptedFileTokenStore(config.dataDir, key);
  const cache = new HealthCache({
    path: join(config.dataDir, "cache.db"),
    key,
    encrypt: config.cacheEncryption,
    ttlHours: config.cacheTtlHours,
  });
  return { key, store, cache };
}

async function main(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      stdio: { type: "boolean", default: false },
      http: { type: "boolean", default: false },
      host: { type: "string", default: "127.0.0.1" },
      port: { type: "string", default: "3333" },
      profile: { type: "string" },
      "login-hint": { type: "string" },
      "sync-on-start": { type: "boolean", default: false },
      "allow-non-loopback": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    say(USAGE);
    return;
  }

  loadDotEnv();
  const config = loadConfig();
  const log: Logger = createLogger(config.logLevel);
  const [command = "serve", sub] = positionals;
  const requestedProfile = values.profile !== undefined ? normalizeProfileId(values.profile) : undefined;

  switch (command) {
    case "auth": {
      const provider = providerFromArg(sub);
      const profile = requestedProfile ?? DEFAULT_PROFILE_ID;
      const { store, cache } = openContext(config);
      cache.close();
      const onAuthorizeUrl = (url: string) =>
        say(`\nOpen this URL in your browser to sign in and approve access:\n\n  ${url}\n\nWaiting for the redirect on the loopback callback...`);
      if (provider === "epic-fhir") {
        if (!config.epic) throw new Error("Set EPIC_FHIR_BASE_URL and EPIC_CLIENT_ID (see .env.example)");
        const r = await loginEpic(config.epic, { store, onAuthorizeUrl, profile });
        reportLogin(r.scopeCheck.missing, r.warnings, `Epic (${profile})`, r.hasRefreshToken || r.hasDynamicClient, profile);
      } else if (provider === "google-health") {
        if (!config.google) throw new Error("Set GOOGLE_CLIENT_ID (and GOOGLE_CLIENT_SECRET for Desktop clients)");
        const r = await loginGoogle(config.google, {
          store,
          onAuthorizeUrl,
          profile,
          loginHint: values["login-hint"],
        });
        reportLogin(r.scopeCheck.missing, r.warnings, `Google Health (${profile})`, r.hasRefreshToken || r.hasDynamicClient, profile);
      } else if (provider === "google-calendar") {
        if (!config.google) throw new Error("Set GOOGLE_CLIENT_ID (and GOOGLE_CLIENT_SECRET for Desktop clients)");
        const r = await loginGoogleCalendar(config.google, {
          store,
          onAuthorizeUrl,
          profile,
          loginHint: values["login-hint"],
        });
        reportLogin(r.scopeCheck.missing, r.warnings, `Google Calendar Brief (${profile})`, r.hasRefreshToken, profile);
      } else {
        throw new Error("Specify a source: chartbridge-mcp auth epic | google | calendar");
      }
      return;
    }

    case "sync": {
      const { store, cache } = openContext(config);
      try {
        const summaries = await syncAll(await buildAdapters(config, store, undefined, requestedProfile), cache, log, {
          retainGoogleHistory: config.retainHistory,
        });
        if (summaries.length === 0) {
          const hint = requestedProfile && requestedProfile !== DEFAULT_PROFILE_ID ? ` --profile ${requestedProfile}` : "";
          say(`No connected sources. Run \`chartbridge-mcp auth google${hint}\` or \`auth epic${hint}\` first.`);
        }
        for (const s of summaries) {
          const label = s.profile === DEFAULT_PROFILE_ID ? s.source : `${s.source} [${s.profile}]`;
          say(`${label}: ${s.ok ? "ok" : `failed — ${s.error}`}${s.counts ? ` ${JSON.stringify(s.counts)}` : ""}`);
          for (const w of s.warnings) say(`  warning: ${w}`);
        }
        if (config.calendarBrief.enabled) {
          await syncCalendarBriefs(config, store, cache, requestedProfile);
        }
      } finally {
        cache.close();
      }
      return;
    }

    case "sync-calendar": {
      if (!config.calendarBrief.enabled) {
        say("Calendar Daily Health Brief is opt-in. Set CHARTBRIDGE_CALENDAR_BRIEF_ENABLED=true to enable.");
        return;
      }
      const { store, cache } = openContext(config);
      try {
        const keys = (await store.list()).filter((k) => parseTokenKey(k).provider === "google-calendar");
        if (keys.length === 0) {
          say("No Google Calendar brief token stored. Run `chartbridge-mcp auth calendar` first.");
          return;
        }
        await syncCalendarBriefs(config, store, cache, requestedProfile);
      } finally {
        cache.close();
      }
      return;
    }

    case "status": {
      const { store, cache } = openContext(config);
      try {
        say(`Data directory: ${config.dataDir}`);
        say(`Cache encryption: ${config.cacheEncryption ? "on (AES-256-GCM)" : "OFF"}`);
        say(
          `Epic configured: ${config.epic ? "yes" : "no"}; Google Health configured: ${config.google ? "yes" : "no"}; Calendar brief: ${config.calendarBrief.enabled ? "enabled" : "off"}`,
        );
        const keys = await store.list();
        const discovered = [...keys.map((k) => parseTokenKey(k).profile), ...cache.listProfiles()];
        const profiles = mergeProfiles(config.profiles, discovered);
        say(`Profiles: ${profiles.map((p) => `${p.label} (${p.id})`).join(", ")}`);
        for (const p of keys) {
          const t = await store.get(p);
          say(`- ${p}: connected; scopes granted: ${t?.grantedScopes.length ?? 0}; renewal: ${RENEWAL_LABEL[renewalMode(t)]}`);
        }
        for (const prof of profiles) {
          for (const s of cache.syncStates(prof.id)) {
            const tag = prof.isDefault ? s.source : `${s.source} [${prof.id}]`;
            say(`- ${tag}: last sync ${s.lastSyncAt}`);
          }
        }
      } finally {
        cache.close();
      }
      return;
    }

    case "renew": {
      const base = providerFromArg(sub);
      if (base === "all") throw new Error("Specify a source: chartbridge-mcp renew epic | google | calendar");
      const profile = requestedProfile ?? DEFAULT_PROFILE_ID;
      const tokenKey = providerTokenKey(base, profile);
      const client = base === "epic-fhir" ? config.epic : config.google;
      if (!client) throw new Error(`${base} is not configured`);
      const { store, cache } = openContext(config);
      cache.close();
      const mode = renewalMode(await store.get(tokenKey));
      await renewAccessToken(tokenKey, store, client);
      say(`${tokenKey}: access renewed via ${RENEWAL_LABEL[mode]}.`);
      return;
    }

    case "logout": {
      const base = providerFromArg(sub);
      const { store, cache } = openContext(config);
      try {
        if (base === "all" && requestedProfile === undefined) {
          for (const p of await store.list()) await store.delete(p);
          cache.clear();
          say("Deleted all stored tokens and cached records.");
        } else if (base === "all" && requestedProfile !== undefined) {
          for (const key of await store.list()) {
            if (parseTokenKey(key).profile === requestedProfile) await store.delete(key);
          }
          cache.clear(undefined, requestedProfile);
          say(`Deleted stored tokens and cached records for profile "${requestedProfile}".`);
        } else if (base !== "all") {
          const profile = requestedProfile ?? DEFAULT_PROFILE_ID;
          const tokenKey = providerTokenKey(base, profile);
          await store.delete(tokenKey);
          if (base !== "google-calendar") cache.clear(base, profile);
          say(`Deleted stored tokens${base === "google-calendar" ? "" : " and cached records"} for ${tokenKey}.`);
        }
      } finally {
        cache.close();
      }
      return;
    }

    case "dashboard":
    case "serve": {
      const useHttp = command === "dashboard" || values.http;
      if (values.stdio && useHttp) throw new Error("Choose either --stdio or --http, not both");
      const { key, store, cache } = openContext(config);
      if (values["sync-on-start"]) {
        await syncAll(await buildAdapters(config, store), cache, log);
      }
      const ctx = { reader: cache, profiles: config.profiles };
      const shutdown = () => {
        cache.close();
        process.exit(0);
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
      if (useHttp) {
        const port = Number(values.port);
        if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid --port");
        const extraAllowedHosts = config.publicHost ? [config.publicHost] : [];
        const extraAllowedOrigins = config.publicHost ? [`https://${config.publicHost}`, `http://${config.publicHost}`] : [];
        const accessControl = new AccessControlManager({
          dataDir: config.dataDir,
          vaultKey: key,
          envEmailRules: config.envEmailAccessRules,
          bootstrapMasterAccount: config.bootstrapMasterAccount,
        });
        const runLiveSync = createCoalescedLiveSyncRunner(async (prof) => {
          const s = await syncGoogleLive(config, store, cache, log, undefined, prof);
          return s ? [s] : [];
        });
        const getProfiles = async (): Promise<ProfileStatus[]> => {
          const keys = await store.list();
          const connectedSet = new Set(keys);
          const discovered = [...keys.map((k) => parseTokenKey(k).profile), ...cache.listProfiles()];
          const merged = mergeProfiles(config.profiles, discovered);
          return merged.map((p) => {
            const states = cache.syncStates(p.id);
            const googleSync = states.find((s) => s.source === "google-health");
            return {
              id: p.id,
              label: p.label,
              isDefault: p.isDefault,
              connected: {
                googleHealth: connectedSet.has(providerTokenKey("google-health", p.id)),
                epic: connectedSet.has(providerTokenKey("epic-fhir", p.id)),
              },
              lastSyncAt: googleSync?.lastSyncAt ?? states[0]?.lastSyncAt ?? null,
            };
          });
        };
        let autoTimer: ReturnType<typeof setInterval> | undefined;
        if (config.autoSyncSeconds > 0 && config.google) {
          autoTimer = setInterval(() => {
            void syncAllGoogleLive(config, store, cache, log);
          }, config.autoSyncSeconds * 1000);
          autoTimer.unref();
          // Kick off one fast live refresh right away so today's vitals are fresh on boot.
          void syncAllGoogleLive(config, store, cache, log);
        }
        process.on("SIGINT", () => {
          if (autoTimer) clearInterval(autoTimer);
        });
        process.on("SIGTERM", () => {
          if (autoTimer) clearInterval(autoTimer);
        });
        await startHttp(ctx, log, {
          host: values.host!,
          port,
          allowNonLoopback: values["allow-non-loopback"],
          extraAllowedHosts,
          extraAllowedOrigins,
          authToken: config.httpAuthToken,
          webGoogleAuth: config.webGoogleAuth,
          accessControl,
          publicBaseUrl: config.publicHost ? `https://${config.publicHost}` : undefined,
          autoSyncSeconds: config.google ? config.autoSyncSeconds : 0,
          getProfiles,
          onLiveSync: runLiveSync,
          onSync: async (profile) =>
            syncAll(await buildAdapters(config, store, undefined, profile), cache, log, {
              retainGoogleHistory: config.retainHistory,
            }),
          assistant: config.assistant,
        });
        const displayBase = config.publicHost ? `https://${config.publicHost}` : `http://${values.host}:${port}`;
        say(`\nLocal Health Dashboard: ${displayBase}/`);
        say(`MCP HTTP Endpoint:      ${displayBase}/mcp${config.httpAuthToken ? " (Bearer auth enabled)" : ""}\n`);
      } else {
        await startStdio(ctx, log);
      }
      return;
    }

    default:
      say(USAGE);
      process.exitCode = 2;
  }
}

const RENEWAL_LABEL = {
  "refresh-token": "refresh token",
  "device-key": "device key (Epic dynamic client)",
  none: "none (sign in again when it expires)",
} as const;

function reportLogin(missing: string[], warnings: string[], label: string, lasting: boolean, profile: string): void {
  say(`\n${label} connected. Tokens are stored encrypted on this machine.`);
  if (lasting) say("Lasting access is set up: ChartBridge renews access automatically for the period you approved.");
  if (missing.length) say(`Not granted (those tools will return fewer records): ${missing.join(", ")}`);
  for (const w of warnings) say(`warning: ${w}`);
  const profileFlag = profile !== DEFAULT_PROFILE_ID ? ` --profile ${profile}` : "";
  say(`Next: run \`chartbridge-mcp sync${profileFlag}\` to populate the local cache.`);
}

main(process.argv.slice(2)).catch((err: unknown) => {
  const log = createLogger("error");
  log.error(err instanceof Error ? err.message : "Unexpected error");
  process.exitCode = 1;
});
