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
import type { TokenStore } from "../auth/token-store.js";
import type { Logger } from "../logger.js";
import { safeErrorMessage } from "../mcp/sanitize.js";
import type { HealthCache } from "../storage/db.js";

export interface SyncSummary {
  source: SourceId;
  ok: boolean;
  counts?: Record<string, number>;
  warnings: string[];
  error?: string;
}

export async function buildAdapters(config: AppConfig, store: TokenStore, fetchImpl?: FetchLike): Promise<HealthDataAdapter[]> {
  const adapters: HealthDataAdapter[] = [];

  const epicTokens = config.epic ? await store.get("epic-fhir") : undefined;
  if (config.epic && epicTokens?.patientId) {
    const client = new FhirClient({
      baseUrl: config.epic.fhirBaseUrl,
      getAccessToken: accessTokenProvider("epic-fhir", store, { clientId: config.epic.clientId }, fetchImpl),
      fetchImpl,
    });
    adapters.push(new EpicFhirAdapter({ client, patientId: epicTokens.patientId, grantedScopes: epicTokens.grantedScopes }));
  }

  const googleTokens = config.google ? await store.get("google-health") : undefined;
  if (config.google && googleTokens) {
    const client = new GoogleHealthClient({
      getAccessToken: accessTokenProvider(
        "google-health",
        store,
        { clientId: config.google.clientId, clientSecret: config.google.clientSecret },
        fetchImpl,
      ),
      fetchImpl,
    });
    adapters.push(new GoogleHealthAdapter({ client, grantedScopes: googleTokens.grantedScopes }));
  }
  return adapters;
}

export async function syncAll(adapters: HealthDataAdapter[], cache: HealthCache, log: Logger): Promise<SyncSummary[]> {
  const out: SyncSummary[] = [];
  for (const adapter of adapters) {
    try {
      const result = await adapter.fetchAll();
      cache.replaceSource(result);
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
      log.info("sync complete", { source: adapter.source, counts });
      out.push({ source: adapter.source, ok: true, counts, warnings: result.warnings });
    } catch (err) {
      const error = safeErrorMessage(err);
      log.warn("sync failed", { source: adapter.source, error });
      out.push({ source: adapter.source, ok: false, warnings: [], error });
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
): Promise<SyncSummary | undefined> {
  const googleTokens = config.google ? await store.get("google-health") : undefined;
  if (!config.google || !googleTokens) return undefined;

  const client = new GoogleHealthClient({
    getAccessToken: accessTokenProvider(
      "google-health",
      store,
      { clientId: config.google.clientId, clientSecret: config.google.clientSecret },
      fetchImpl,
    ),
    fetchImpl,
  });
  const adapter = new GoogleHealthAdapter({
    client,
    grantedScopes: googleTokens.grantedScopes,
    lookbackDays: 2,
    dataTypes: ["heart-rate", "steps", "oxygen-saturation", "daily-resting-heart-rate"],
    rollupDataTypes: ["active-minutes", "total-calories", "floors"],
  });

  try {
    const result = await adapter.fetchAll();
    cache.mergeSource(result);
    const counts = { vitals: result.records.vitals.length };
    log.debug("live google sync complete", { counts });
    return { source: "google-health", ok: true, counts, warnings: result.warnings };
  } catch (err) {
    const error = safeErrorMessage(err);
    log.warn("live google sync failed", { error });
    return { source: "google-health", ok: false, warnings: [], error };
  }
}
