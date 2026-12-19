/**
 * Builds a populated HealthCache from synthetic fixtures for storage/tool/server tests.
 */
import { FhirClient } from "../src/adapters/epic-fhir/client.js";
import { EpicFhirAdapter } from "../src/adapters/epic-fhir/adapter.js";
import { EPIC_READ_SCOPES } from "../src/adapters/epic-fhir/scopes.js";
import { GoogleHealthClient } from "../src/adapters/google-health/client.js";
import { GoogleHealthAdapter } from "../src/adapters/google-health/adapter.js";
import { GOOGLE_HEALTH_READ_SCOPES } from "../src/adapters/google-health/scopes.js";
import { HealthCache } from "../src/storage/db.js";
import { epicRoutes, FHIR_BASE, fixture, mockFetch, TEST_NOW } from "./helpers.js";

export const TEST_KEY = Buffer.alloc(32, 42);

export async function seededCache(opts: { encrypt?: boolean; ttlHours?: number; now?: () => number } = {}) {
  const cache = new HealthCache({
    path: ":memory:",
    key: TEST_KEY,
    encrypt: opts.encrypt ?? true,
    ttlHours: opts.ttlHours ?? 24,
    now: opts.now ?? (() => TEST_NOW.getTime()),
  });

  const epicFetch = mockFetch(epicRoutes()).fetch;
  const epic = new EpicFhirAdapter({
    client: new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: async () => "t", fetchImpl: epicFetch }),
    patientId: "synthetic-patient-001",
    grantedScopes: [...EPIC_READ_SCOPES],
    now: () => TEST_NOW,
  });
  cache.replaceSource(await epic.fetchAll());

  const gdata = fixture<Record<string, unknown>>("google-health/data-points.json");
  const gfetch = mockFetch([
    (url) => {
      const m = /\/dataTypes\/([a-z-]+)\/dataPoints$/.exec(url.pathname);
      return m && gdata[m[1]!] ? { json: gdata[m[1]!] } : undefined;
    },
  ]).fetch;
  const google = new GoogleHealthAdapter({
    client: new GoogleHealthClient({ getAccessToken: async () => "t", fetchImpl: gfetch }),
    grantedScopes: [...GOOGLE_HEALTH_READ_SCOPES],
    now: () => TEST_NOW,
  });
  cache.replaceSource(await google.fetchAll());
  return cache;
}
