/**
 * Google Health API v4 adapter: wearable/wellness vitals only.
 */
import type { HealthDataAdapter, SyncResult } from "../types.js";
import { emptyRecords } from "../types.js";
import { GoogleHealthError, type GoogleHealthClient } from "./client.js";
import { mapDataPoint, mapHeartRateRollupPoint, mapRollupDataPoint } from "./mapper.js";
import {
  ALL_LIST_DATA_TYPES,
  GOOGLE_HEALTH_READ_SCOPES,
  ROLLUP_ONLY_DATA_TYPES,
  type RollupOnlyDataType,
  type VitalListDataType,
} from "./scopes.js";

const SCOPE_FOR_LIST_TYPE: Record<VitalListDataType, string> = {
  "heart-rate": GOOGLE_HEALTH_READ_SCOPES[0],
  "daily-resting-heart-rate": GOOGLE_HEALTH_READ_SCOPES[0],
  "oxygen-saturation": GOOGLE_HEALTH_READ_SCOPES[0],
  weight: GOOGLE_HEALTH_READ_SCOPES[0],
  "body-fat": GOOGLE_HEALTH_READ_SCOPES[0],
  "daily-heart-rate-variability": GOOGLE_HEALTH_READ_SCOPES[0],
  "daily-respiratory-rate": GOOGLE_HEALTH_READ_SCOPES[0],
  steps: GOOGLE_HEALTH_READ_SCOPES[1],
  distance: GOOGLE_HEALTH_READ_SCOPES[1],
  exercise: GOOGLE_HEALTH_READ_SCOPES[1],
  "daily-heart-rate-zones": GOOGLE_HEALTH_READ_SCOPES[1],
  sleep: GOOGLE_HEALTH_READ_SCOPES[2],
};

const SCOPE_FOR_ROLLUP_TYPE: Record<RollupOnlyDataType, string> = {
  floors: GOOGLE_HEALTH_READ_SCOPES[1],
  "total-calories": GOOGLE_HEALTH_READ_SCOPES[1],
  "active-minutes": GOOGLE_HEALTH_READ_SCOPES[1],
  "calories-in-heart-rate-zone": GOOGLE_HEALTH_READ_SCOPES[1],
  "time-in-heart-rate-zone": GOOGLE_HEALTH_READ_SCOPES[1],
};

export interface GoogleHealthAdapterOptions {
  client: GoogleHealthClient;
  grantedScopes: string[];
  profile?: string;
  lookbackDays?: number;
  dataTypes?: readonly VitalListDataType[];
  rollupDataTypes?: readonly RollupOnlyDataType[];
  now?: () => Date;
}

export class GoogleHealthAdapter implements HealthDataAdapter {
  readonly source = "google-health" as const;
  readonly profile: string;

  constructor(private readonly opts: GoogleHealthAdapterOptions) {
    this.profile = opts.profile ?? "default";
  }

  async fetchAll(): Promise<SyncResult> {
    const now = this.opts.now?.() ?? new Date();
    const fetchedAt = now.toISOString();
    const start = new Date(now.getTime() - (this.opts.lookbackDays ?? 30) * 86_400_000);
    const granted = new Set(this.opts.grantedScopes);
    const records = emptyRecords();
    const warnings: string[] = [];

    for (const dataType of this.opts.dataTypes ?? ALL_LIST_DATA_TYPES) {
      if (!granted.has(SCOPE_FOR_LIST_TYPE[dataType])) {
        warnings.push(`Skipped ${dataType}: scope not granted`);
        continue;
      }
      try {
        if (dataType === "heart-rate") {
          // Heart rate is sampled every 1-5s on wearables, so raw listing quickly hits
          // pagination caps. Pull 5-minute physical rollups (max 14d; we request up to 7d
          // = 2,016 windows in one call) for complete intraday coverage, plus the latest raw
          // page for exact current BPM.
          const hrRollupStart = new Date(Math.max(start.getTime(), now.getTime() - 7 * 86_400_000));
          try {
            const windows = await this.opts.client.rollUp("heart-rate", { start: hrRollupStart, end: now }, 300, 5000);
            for (const wp of windows) {
              const v = mapHeartRateRollupPoint(wp, fetchedAt);
              if (v) records.vitals.push(v);
            }
          } catch (err) {
            if (!(err instanceof GoogleHealthError && (err.status === 400 || err.status === 403 || err.status === 404))) {
              throw err;
            }
          }
          const rawStart = new Date(Math.max(start.getTime(), now.getTime() - 2 * 3_600_000));
          const points = await this.opts.client.reconcileDataPoints("heart-rate", { start: rawStart, end: now }, { maxPages: 1, pageSize: 200 });
          for (const dp of points) {
            const v = mapDataPoint("heart-rate", dp, fetchedAt);
            if (v) records.vitals.push(v);
          }
          continue;
        }
        // Use Google Health's official :reconcile endpoint for all data types so simultaneous
        // multi-device wear (e.g. Pixel Watch 4 + Fitbit Air) picks the higher-performing device
        // during overlap and seamlessly preserves the other device when the watch is off-wrist.
        const points = await this.opts.client.reconcileDataPoints(
          dataType,
          { start, end: now },
          dataType === "sleep" ? { pageSize: 25 } : undefined,
        );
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

    for (const rollupType of this.opts.rollupDataTypes ?? ROLLUP_ONLY_DATA_TYPES) {
      if (!granted.has(SCOPE_FOR_ROLLUP_TYPE[rollupType])) {
        warnings.push(`Skipped ${rollupType}: scope not granted`);
        continue;
      }
      try {
        const points = await this.opts.client.dailyRollUp(rollupType, { start, end: now });
        for (const rp of points) {
          const v = mapRollupDataPoint(rollupType, rp, fetchedAt);
          if (v) records.vitals.push(v);
        }
      } catch (err) {
        if (err instanceof GoogleHealthError && (err.status === 403 || err.status === 404)) {
          warnings.push(`Skipped ${rollupType}: API returned HTTP ${err.status}`);
          continue;
        }
        if (err instanceof GoogleHealthError && err.status === 400 && /INVALID_ARGUMENT/.test(err.message)) {
          warnings.push(`Skipped ${rollupType}: ${err.message}`);
          continue;
        }
        throw err;
      }
    }

    return { source: this.source, profile: this.profile, records, grantedScopes: [...granted], warnings };
  }
}
