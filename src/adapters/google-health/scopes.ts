/**
 * Google Health API v4 OAuth scopes and data-type catalog (read-only).
 *
 * Reference: https://developers.google.com/health/reference/rest
 */
export const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const GOOGLE_HEALTH_API_BASE = "https://health.googleapis.com/v4/";

const SCOPE_PREFIX = "https://www.googleapis.com/auth/googlehealth.";

/** Explicit read-only scopes. Write scopes are never requested. */
export const GOOGLE_HEALTH_READ_SCOPES = [
  `${SCOPE_PREFIX}health_metrics_and_measurements.readonly`,
  `${SCOPE_PREFIX}activity_and_fitness.readonly`,
  `${SCOPE_PREFIX}sleep.readonly`,
] as const;

/**
 * Data types that only support rollUp/dailyRollUp. Calling `dataPoints` list on these
 * returns an error, so the client refuses to do so.
 */
export const ROLLUP_ONLY_DATA_TYPES = [
  "floors",
  "total-calories",
  "active-minutes",
  "calories-in-heart-rate-zone",
  "time-in-heart-rate-zone",
] as const;

export type RollupOnlyDataType = (typeof ROLLUP_ONLY_DATA_TYPES)[number];

/** Core data types ChartBridge lists for the vitals tool (all support `list`). */
export const VITAL_LIST_DATA_TYPES = [
  "heart-rate",
  "daily-resting-heart-rate",
  "oxygen-saturation",
  "weight",
  "sleep",
  "steps",
] as const;

/** Additional read-only Google Health v4 list types covered by the same three scopes. */
export const EXTRA_LIST_DATA_TYPES = [
  "distance",
  "exercise",
  "daily-heart-rate-variability",
  "daily-respiratory-rate",
  "daily-heart-rate-zones",
  "body-fat",
] as const;

export const ALL_LIST_DATA_TYPES = [...VITAL_LIST_DATA_TYPES, ...EXTRA_LIST_DATA_TYPES] as const;

export type VitalListDataType = (typeof ALL_LIST_DATA_TYPES)[number];

export function isRollupOnly(dataType: string): dataType is RollupOnlyDataType {
  return (ROLLUP_ONLY_DATA_TYPES as readonly string[]).includes(dataType);
}

export function isReadOnlyGoogleScope(scope: string): boolean {
  return scope.startsWith(SCOPE_PREFIX) && scope.endsWith(".readonly");
}
