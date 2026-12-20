/**
 * Google Health API v4 adapter: wearable/wellness vitals only.
 */
import type { HealthDataAdapter, SyncResult } from "../types.js";
import { emptyRecords } from "../types.js";
import { GoogleHealthError, type GoogleHealthClient } from "./client.js";
import { mapDataPoint } from "./mapper.js";
import { GOOGLE_HEALTH_READ_SCOPES, VITAL_LIST_DATA_TYPES, type VitalListDataType } from "./scopes.js";

const SCOPE_FOR_TYPE: Record<VitalListDataType, string> = {
  "heart-rate": GOOGLE_HEALTH_READ_SCOPES[0],
  "daily-resting-heart-rate": GOOGLE_HEALTH_READ_SCOPES[0],
  "oxygen-saturation": GOOGLE_HEALTH_READ_SCOPES[0],
  weight: GOOGLE_HEALTH_READ_SCOPES[0],
  steps: GOOGLE_HEALTH_READ_SCOPES[1],
  sleep: GOOGLE_HEALTH_READ_SCOPES[2],
};

export interface GoogleHealthAdapterOptions {
  client: GoogleHealthClient;
  grantedScopes: string[];
  lookbackDays?: number;
  dataTypes?: readonly VitalListDataType[];
  now?: () => Date;
}

export class GoogleHealthAdapter implements HealthDataAdapter {
  readonly source = "google-health" as const;

  constructor(private readonly opts: GoogleHealthAdapterOptions) {}

  async fetchAll(): Promise<SyncResult> {
    const now = this.opts.now?.() ?? new Date();
    const fetchedAt = now.toISOString();
    const start = new Date(now.getTime() - (this.opts.lookbackDays ?? 30) * 86_400_000);
    const granted = new Set(this.opts.grantedScopes);
    const records = emptyRecords();
    const warnings: string[] = [];

    for (const dataType of this.opts.dataTypes ?? VITAL_LIST_DATA_TYPES) {
      if (!granted.has(SCOPE_FOR_TYPE[dataType])) {
        warnings.push(`Skipped ${dataType}: scope not granted`);
        continue;
      }
      try {
        const points = await this.opts.client.listDataPoints(dataType, { start, end: now });
        for (const dp of points) {
          const v = mapDataPoint(dataType, dp, fetchedAt);
          if (v) records.vitals.push(v);
        }
      } catch (err) {
        if (err instanceof GoogleHealthError && (err.status === 403 || err.status === 404)) {
          warnings.push(`Skipped ${dataType}: API returned HTTP ${err.status}`);
          continue;
        }
        // A request Google rejects for one data type shouldn't sink the whole sync.
        if (err instanceof GoogleHealthError && err.status === 400 && /INVALID_ARGUMENT/.test(err.message)) {
          warnings.push(`Skipped ${dataType}: ${err.message}`);
          continue;
        }
        throw err;
      }
    }
    return { source: this.source, records, grantedScopes: [...granted], warnings };
  }
}
