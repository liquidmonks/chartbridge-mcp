/**
 * Sync orchestration: pull from each connected source via its adapter and atomically
 * replace that source's rows in the local cache. Network access happens only here (and in
 * the auth flows), never inside MCP tool calls.
 */
import type { AppConfig } from "../config.js";
import { FhirClient } from "../adapters/epic-fhir/client.js";
import { EpicFhirAdapter } from "../adapters/epic-fhir/adapter.js";
import { GoogleHealthClient } from "../adapters/google-health/client.js";
import { GoogleHealthAdapter } from "../adapters/google-health/adapter.js";
import type { HealthDataAdapter, SourceId } from "../adapters/types.js";
import { accessTokenProvider } from "../auth/flows.js";
import type { FetchLike } from "../auth/oauth.js";
import { parseTokenKey, providerTokenKey, type TokenStore } from "../auth/token-store.js";
import type { Logger } from "../logger.js";
import { safeErrorMessage } from "../mcp/sanitize.js";
import { DEFAULT_PROFILE_ID, normalizeProfileId } from "../profiles.js";
import type { HealthCache } from "../storage/db.js";

export interface SyncSummary {
  source: SourceId;
  profile: string;
  ok: boolean;
  counts?: Record<string, number>;
  warnings: string[];
  error?: string;
}

export async function buildAdapters(
  config: AppConfig,
  store: TokenStore,
  fetchImpl?: FetchLike,
  profile?: string,
): Promise<HealthDataAdapter[]> {
  const adapters: HealthDataAdapter[] = [];
  const targetProfile = profile !== undefined ? normalizeProfileId(profile) : undefined;

  // Epic FHIR (either a single requested profile or all connected Epic profiles)
  if (config.epic) {
    const epicProfiles: string[] = [];
    if (targetProfile) {
      epicProfiles.push(targetProfile);
    } else {
      const keys = await store.list();
      for (const k of keys) {
        const parsed = parseTokenKey(k);
        if (parsed.provider === "epic-fhir" && !epicProfiles.includes(parsed.profile)) {
          epicProfiles.push(parsed.profile);
        }
      }
      epicProfiles.sort((a, b) => (a === DEFAULT_PROFILE_ID ? -1 : b === DEFAULT_PROFILE_ID ? 1 : a.localeCompare(b)));
    }

    for (const prof of epicProfiles) {
      const key = providerTokenKey("epic-fhir", prof);
      const epicTokens = await store.get(key);
      if (!epicTokens?.patientId) continue;
      const client = new FhirClient({
        baseUrl: config.epic.fhirBaseUrl,
        getAccessToken: accessTokenProvider(key, store, { clientId: config.epic.clientId }, fetchImpl),
        fetchImpl,
      });
      adapters.push(
        new EpicFhirAdapter({
          client,
          patientId: epicTokens.patientId,
          grantedScopes: epicTokens.grantedScopes,
          profile: prof,
        }),
      );
    }
  }

  // Google Health (either a single requested profile or all connected Google Health profiles)
  if (config.google) {
    const googleProfiles: string[] = [];
    if (targetProfile) {
      googleProfiles.push(targetProfile);
    } else {
      const keys = await store.list();
      for (const k of keys) {
        const parsed = parseTokenKey(k);
        if (parsed.provider === "google-health" && !googleProfiles.includes(parsed.profile)) {
          googleProfiles.push(parsed.profile);
        }
      }
      // Keep primary first when present
      googleProfiles.sort((a, b) => (a === DEFAULT_PROFILE_ID ? -1 : b === DEFAULT_PROFILE_ID ? 1 : a.localeCompare(b)));
    }

    for (const prof of googleProfiles) {
      const key = providerTokenKey("google-health", prof);
      const googleTokens = await store.get(key);
      if (!googleTokens) continue;
      const client = new GoogleHealthClient({
        getAccessToken: accessTokenProvider(
          key,
          store,
          { clientId: config.google.clientId, clientSecret: config.google.clientSecret },
          fetchImpl,
        ),
        fetchImpl,
      });
      adapters.push(new GoogleHealthAdapter({ client, grantedScopes: googleTokens.grantedScopes, profile: prof }));
    }
  }

  return adapters;
}

export interface SyncAllOptions {
  /** Keep older Google Health history in SQLite instead of wiping rows older than the sync window (default true). */
  retainGoogleHistory?: boolean;
}

export async function syncAll(
  adapters: HealthDataAdapter[],
  cache: HealthCache,
  log: Logger,
  opts: SyncAllOptions = {},
): Promise<SyncSummary[]> {
  const retainGoogleHistory = opts.retainGoogleHistory ?? true;
  const out: SyncSummary[] = [];
  for (const adapter of adapters) {
    const profile = normalizeProfileId(adapter.profile);
    try {
      const result = await adapter.fetchAll();
      if (retainGoogleHistory && adapter.source === "google-health") {
        cache.mergeSource(result, profile);
      } else {
        cache.replaceSource(result, profile);
      }
      const r = result.records;
      const counts = {
        patient: r.patient ? 1 : 0,
        allergies: r.allergies.length,
        medications: r.medications.length,
        conditions: r.conditions.length,
        immunizations: r.immunizations.length,
        vitals: r.vitals.length,
        notes: r.notes.length,
      };
      log.info("sync complete", { source: adapter.source, profile, counts });
      out.push({ source: adapter.source, profile, ok: true, counts, warnings: result.warnings });
    } catch (err) {
      const error = safeErrorMessage(err);
      log.warn("sync failed", { source: adapter.source, profile, error });
      out.push({ source: adapter.source, profile, ok: false, warnings: [], error });
    }
  }
  return out;
}

/**
 * Fast incremental Google Health sync (last 2 days of live vitals & today's rollups)
 * merged into the existing cache without replacing 30-day history.
 */
export async function syncGoogleLive(
  config: AppConfig,
  store: TokenStore,
  cache: HealthCache,
  log: Logger,
  fetchImpl?: FetchLike,
  profile?: string,
): Promise<SyncSummary | undefined> {
  const prof = normalizeProfileId(profile);
  const tokenKey = providerTokenKey("google-health", prof);
  const googleTokens = config.google ? await store.get(tokenKey) : undefined;
  if (!config.google || !googleTokens) return undefined;

  const client = new GoogleHealthClient({
    getAccessToken: accessTokenProvider(
      tokenKey,
      store,
      { clientId: config.google.clientId, clientSecret: config.google.clientSecret },
      fetchImpl,
    ),
    fetchImpl,
  });
  const adapter = new GoogleHealthAdapter({
    client,
    grantedScopes: googleTokens.grantedScopes,
    profile: prof,
    lookbackDays: 2,
    dataTypes: ["heart-rate", "steps", "oxygen-saturation", "daily-resting-heart-rate"],
    rollupDataTypes: ["active-minutes", "total-calories", "floors"],
  });

  try {
    const result = await adapter.fetchAll();
    cache.mergeSource(result, prof);
    const counts = { vitals: result.records.vitals.length };
    log.debug("live google sync complete", { profile: prof, counts });
    return { source: "google-health", profile: prof, ok: true, counts, warnings: result.warnings };
  } catch (err) {
    const error = safeErrorMessage(err);
    log.warn("live google sync failed", { profile: prof, error });
    return { source: "google-health", profile: prof, ok: false, warnings: [], error };
  }
}

/** Run incremental live Google Health sync for every connected Google Health profile. */
export async function syncAllGoogleLive(
  config: AppConfig,
  store: TokenStore,
  cache: HealthCache,
  log: Logger,
  fetchImpl?: FetchLike,
): Promise<SyncSummary[]> {
  if (!config.google) return [];
  const keys = await store.list();
  const summaries: SyncSummary[] = [];
  for (const k of keys) {
    const parsed = parseTokenKey(k);
    if (parsed.provider !== "google-health") continue;
    const s = await syncGoogleLive(config, store, cache, log, fetchImpl, parsed.profile);
    if (s) summaries.push(s);
  }
  return summaries;
}

/**
 * Coalesces concurrent live-sync calls per normalized profile so simultaneous requests
 * (e.g. page load `fresh=1` racing with `Refresh Live` `force=1`) await the in-flight
 * sync promise rather than returning early against stale pre-sync cache rows.
 */
export function createCoalescedLiveSyncRunner(
  runner: (profile: string) => Promise<SyncSummary[]>,
): (profile?: string) => Promise<SyncSummary[]> {
  const inFlight = new Map<string, Promise<SyncSummary[]>>();
  return (profile?: string) => {
    const prof = normalizeProfileId(profile);
    const active = inFlight.get(prof);
    if (active) return active;
    const task = (async () => {
      try {
        return await runner(prof);
      } finally {
        inFlight.delete(prof);
      }
    })();
    inFlight.set(prof, task);
    return task;
  };
}
