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
import { loginEpic, loginGoogle, renewAccessToken, renewalMode } from "./auth/flows.js";
import { EncryptedFileTokenStore, type ProviderId } from "./auth/token-store.js";
import { resolveVaultKey } from "./security/vault-key.js";
import { HealthCache } from "./storage/db.js";
import { buildAdapters, syncAll, syncGoogleLive } from "./sync/sync.js";
import { startHttp, startStdio } from "./mcp/server.js";

const USAGE = `ChartBridge MCP (by Liquid Monks) — local-first, read-only health records MCP server

Usage:
  chartbridge-mcp [serve] [--stdio | --http] [--host 127.0.0.1] [--port 3333]
                          [--sync-on-start] [--allow-non-loopback]
  chartbridge-mcp dashboard              Open local web dashboard + HTTP MCP endpoint on 127.0.0.1
  chartbridge-mcp auth <epic|google>     Connect a data source (OAuth 2.0 + PKCE)
  chartbridge-mcp sync                   Refresh the local encrypted cache
  chartbridge-mcp status                 Show connected sources and last sync
  chartbridge-mcp renew <epic|google>    Renew access now (checks lasting access works)
  chartbridge-mcp logout [epic|google|all]  Delete stored tokens (and cached data for "all")

Not a medical device. Not a HIPAA-covered cloud service. Data stays on this machine.
`;

const say = (msg: string) => process.stderr.write(msg + "\n");

function providerFromArg(arg: string | undefined): ProviderId | "all" {
  if (arg === "epic") return "epic-fhir";
  if (arg === "google") return "google-health";
  if (arg === "all" || arg === undefined) return "all";
  throw new Error(`Unknown source "${arg}" (expected epic, google, or all)`);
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
  return { store, cache };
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

  switch (command) {
    case "auth": {
      const provider = providerFromArg(sub);
      const { store, cache } = openContext(config);
      cache.close();
      const onAuthorizeUrl = (url: string) =>
        say(`\nOpen this URL in your browser to sign in and approve read-only access:\n\n  ${url}\n\nWaiting for the redirect on the loopback callback...`);
      if (provider === "epic-fhir") {
        if (!config.epic) throw new Error("Set EPIC_FHIR_BASE_URL and EPIC_CLIENT_ID (see .env.example)");
        const r = await loginEpic(config.epic, { store, onAuthorizeUrl });
        reportLogin(r.scopeCheck.missing, r.warnings, "Epic", r.hasRefreshToken || r.hasDynamicClient);
      } else if (provider === "google-health") {
        if (!config.google) throw new Error("Set GOOGLE_CLIENT_ID (and GOOGLE_CLIENT_SECRET for Desktop clients)");
        const r = await loginGoogle(config.google, { store, onAuthorizeUrl });
        reportLogin(r.scopeCheck.missing, r.warnings, "Google Health", r.hasRefreshToken || r.hasDynamicClient);
      } else {
        throw new Error("Specify a source: chartbridge-mcp auth epic | google");
      }
      return;
    }

    case "sync": {
      const { store, cache } = openContext(config);
      try {
        const summaries = await syncAll(await buildAdapters(config, store), cache, log);
        if (summaries.length === 0) say("No connected sources. Run `chartbridge-mcp auth epic` or `auth google` first.");
        for (const s of summaries) {
          say(`${s.source}: ${s.ok ? "ok" : `failed — ${s.error}`}${s.counts ? ` ${JSON.stringify(s.counts)}` : ""}`);
          for (const w of s.warnings) say(`  warning: ${w}`);
        }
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
        say(`Epic configured: ${config.epic ? "yes" : "no"}; Google Health configured: ${config.google ? "yes" : "no"}`);
        for (const p of await store.list()) {
          const t = await store.get(p);
          say(`- ${p}: connected; scopes granted: ${t?.grantedScopes.length ?? 0}; renewal: ${RENEWAL_LABEL[renewalMode(t)]}`);
        }
        for (const s of cache.syncStates()) say(`- ${s.source}: last sync ${s.lastSyncAt}`);
      } finally {
        cache.close();
      }
      return;
    }

    case "renew": {
      const provider = providerFromArg(sub);
      if (provider === "all") throw new Error("Specify a source: chartbridge-mcp renew epic | google");
      const client = provider === "epic-fhir" ? config.epic : config.google;
      if (!client) throw new Error(`${provider} is not configured`);
      const { store, cache } = openContext(config);
      cache.close();
      const mode = renewalMode(await store.get(provider));
      await renewAccessToken(provider, store, client);
      say(`${provider}: access renewed via ${RENEWAL_LABEL[mode]}.`);
      return;
    }

    case "logout": {
      const provider = providerFromArg(sub);
      const { store, cache } = openContext(config);
      try {
        if (provider === "all") {
          for (const p of await store.list()) await store.delete(p);
          cache.clear();
          say("Deleted all stored tokens and cached records.");
        } else {
          await store.delete(provider);
          cache.clear(provider);
          say(`Deleted stored tokens and cached records for ${provider}.`);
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
      const { store, cache } = openContext(config);
      if (values["sync-on-start"]) {
        await syncAll(await buildAdapters(config, store), cache, log);
      }
      const ctx = { reader: cache };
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
        let syncInFlight = false;
        const runLiveSync = async () => {
          if (syncInFlight) return [];
          syncInFlight = true;
          try {
            const s = await syncGoogleLive(config, store, cache, log);
            return s ? [s] : [];
          } finally {
            syncInFlight = false;
          }
        };
        let autoTimer: ReturnType<typeof setInterval> | undefined;
        if (config.autoSyncSeconds > 0 && config.google) {
          autoTimer = setInterval(() => {
            void runLiveSync();
          }, config.autoSyncSeconds * 1000);
          autoTimer.unref();
          // Kick off one fast live refresh right away so today's vitals are fresh on boot.
          void runLiveSync();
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
          publicBaseUrl: config.publicHost ? `https://${config.publicHost}` : undefined,
          autoSyncSeconds: config.google ? config.autoSyncSeconds : 0,
          onLiveSync: runLiveSync,
          onSync: async () => syncAll(await buildAdapters(config, store), cache, log),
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

function reportLogin(missing: string[], warnings: string[], label: string, lasting: boolean): void {
  say(`\n${label} connected. Tokens are stored encrypted on this machine.`);
  if (lasting) say("Lasting access is set up: ChartBridge renews access automatically for the period you approved.");
  if (missing.length) say(`Not granted (those tools will return fewer records): ${missing.join(", ")}`);
  for (const w of warnings) say(`warning: ${w}`);
  say("Next: run `chartbridge-mcp sync` to populate the local cache.");
}

main(process.argv.slice(2)).catch((err: unknown) => {
  const log = createLogger("error");
  log.error(err instanceof Error ? err.message : "Unexpected error");
  process.exitCode = 1;
});
