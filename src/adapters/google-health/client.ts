/**
 * Google Health API v4 REST client (read-only).
 *
 *   GET  /v4/users/me/dataTypes/{dataType}/dataPoints          (list)
 *   POST /v4/users/me/dataTypes/{dataType}/dataPoints:dailyRollUp  (read-only aggregate query)
 *
 * `:dailyRollUp` uses POST for its query body but does not mutate data. No create, patch,
 * or batchDelete methods are implemented.
 */
import { z } from "zod";
import type { FetchLike } from "../../auth/oauth.js";
import { GOOGLE_HEALTH_API_BASE, isRollupOnly } from "./scopes.js";

export class GoogleHealthError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GoogleHealthError";
  }
}

/** Loose schema: each DataPoint carries exactly one data-type-specific union field. */
export const DataPointSchema = z
  .object({
    name: z.string().optional(),
    dataPointName: z.string().optional(),
    dataSource: z.record(z.string(), z.unknown()).optional(),
  })
  .catchall(z.unknown());

export type DataPoint = z.infer<typeof DataPointSchema>;

const ListResponseSchema = z.object({
  dataPoints: z.array(DataPointSchema).optional().default([]),
  nextPageToken: z.string().optional(),
});

const RollupResponseSchema = z
  .object({
    rollupDataPoints: z.array(z.record(z.string(), z.unknown())).optional().default([]),
    nextPageToken: z.string().optional(),
  })
  .passthrough();

const DATA_TYPE_PATTERN = /^[a-z][a-z0-9-]{1,63}$/;

/**
 * Filter record kinds per https://developers.google.com/health/filters. Each kind accepts a
 * different time field; anything else is rejected with
 * INVALID_DATA_POINT_FILTER_DATA_TYPE_RESTRICTION.
 */
const SAMPLE_TYPES = new Set(["heart-rate", "oxygen-saturation", "weight", "body-fat", "blood-glucose", "height"]);
const DAILY_TYPE = /^daily-/;
const DATE_FILTER_TYPES = new Set(["heart-rate-variability"]);

/** Data type ID in the snake_case form filters require (e.g. `daily_resting_heart_rate`). */
export function filterField(dataType: string): string {
  return dataType.replace(/-/g, "_");
}

/** Builds the `[start, end)` list filter for a data type using the field its record kind supports. */
export function listFilter(dataType: string, range: { start: Date; end: Date }): string {
  const f = filterField(dataType);
  let field: string;
  let lo: string;
  let hi: string;
  if (DAILY_TYPE.test(dataType) || DATE_FILTER_TYPES.has(dataType)) {
    // Daily summaries filter on a civil date; end is exclusive, so include today.
    field = `${f}.date`;
    lo = range.start.toISOString().slice(0, 10);
    hi = new Date(range.end.getTime() + 86_400_000).toISOString().slice(0, 10);
  } else if (dataType === "exercise") {
    // Exercise sessions filter on civil_start_time (ISO local datetime without trailing Z).
    field = `${f}.interval.civil_start_time`;
    lo = range.start.toISOString().slice(0, 19);
    hi = range.end.toISOString().slice(0, 19);
  } else {
    if (SAMPLE_TYPES.has(dataType)) field = `${f}.sample_time.physical_time`;
    else if (dataType === "sleep") field = `${f}.interval.end_time`;
    else field = `${f}.interval.start_time`;
    lo = range.start.toISOString();
    hi = range.end.toISOString();
  }
  return `${field} >= "${lo}" AND ${field} < "${hi}"`;
}

/** Converts kebab-case data type IDs to the camelCase field used in response payloads. */
export function dataTypeField(dataType: string): string {
  return dataType.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

/**
 * Extracts Google's structured API error (`error.status` / `error.message`) for diagnostics.
 * These describe the request, never user health data; capped in length and control chars stripped.
 */
async function safeErrorDetail(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { status?: unknown; message?: unknown } };
    const status = typeof body.error?.status === "string" ? body.error.status : "";
    const message = typeof body.error?.message === "string" ? body.error.message : "";
    // eslint-disable-next-line no-control-regex
    const text = `${status} ${message}`.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 300);
    return text ? `: ${text}` : "";
  } catch {
    return "";
  }
}

export interface GoogleHealthClientOptions {
  getAccessToken: () => Promise<string>;
  fetchImpl?: FetchLike;
  baseUrl?: string;
  maxPages?: number;
  timeoutMs?: number;
}

export class GoogleHealthClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly maxPages: number;
  private readonly timeoutMs: number;

  constructor(private readonly opts: GoogleHealthClientOptions) {
    this.baseUrl = opts.baseUrl ?? GOOGLE_HEALTH_API_BASE;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.maxPages = opts.maxPages ?? 10;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  private parent(dataType: string): string {
    if (!DATA_TYPE_PATTERN.test(dataType)) throw new GoogleHealthError(`Invalid data type: ${dataType}`);
    return `users/me/dataTypes/${dataType}/dataPoints`;
  }

  private async request(url: string, init: RequestInit): Promise<unknown> {
    const token = await this.opts.getAccessToken();
    const res = await this.fetchImpl(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Accept: "application/json", Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new GoogleHealthError(
        `Google Health API request failed (HTTP ${res.status})${await safeErrorDetail(res)}`,
        res.status,
      );
    }
    return res.json();
  }

  /**
   * List raw data points for a data type within [start, end). Refuses rollup-only types.
   */
  async listDataPoints(
    dataType: string,
    range: { start: Date; end: Date },
    opts?: { maxPages?: number; pageSize?: number },
  ): Promise<DataPoint[]> {
    if (isRollupOnly(dataType)) {
      throw new GoogleHealthError(`"${dataType}" is rollup-only; use dailyRollUp instead of list`);
    }
    const filter = listFilter(dataType, range);
    const maxPages = opts?.maxPages ?? this.maxPages;

    const out: DataPoint[] = [];
    let pageToken: string | undefined;
    let pages = 0;
    do {
      const url = new URL(this.parent(dataType), this.baseUrl);
      url.searchParams.set("filter", filter);
      if (opts?.pageSize) url.searchParams.set("pageSize", String(opts.pageSize));
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const parsed = ListResponseSchema.safeParse(await this.request(url.toString(), { method: "GET" }));
      if (!parsed.success) throw new GoogleHealthError(`Unexpected list response for ${dataType}`);
      out.push(...parsed.data.dataPoints);
      pageToken = parsed.data.nextPageToken;
      pages++;
    } while (pageToken && pages < maxPages);
    return out;
  }

  /**
   * Reconcile data points from multiple sources into a single deduplicated stream
   * (`GET .../dataPoints:reconcile`). Recommended by Google Health API v4 for `sleep`
   * so overlapping sessions from multiple devices/apps collapse into one canonical night.
   */
  async reconcileDataPoints(
    dataType: string,
    range: { start: Date; end: Date },
    opts?: { maxPages?: number; pageSize?: number },
  ): Promise<DataPoint[]> {
    if (isRollupOnly(dataType)) {
      throw new GoogleHealthError(`"${dataType}" is rollup-only; use dailyRollUp instead of reconcile`);
    }
    const filter = listFilter(dataType, range);
    const maxPages = opts?.maxPages ?? this.maxPages;
    const requestedPageSize = opts?.pageSize;
    const pageSize =
      dataType === "sleep" && requestedPageSize !== undefined
        ? Math.min(25, Math.max(1, Math.trunc(requestedPageSize)))
        : requestedPageSize;

    const out: DataPoint[] = [];
    let pageToken: string | undefined;
    let pages = 0;
    do {
      const url = new URL(`${this.parent(dataType)}:reconcile`, this.baseUrl);
      url.searchParams.set("filter", filter);
      if (pageSize) url.searchParams.set("pageSize", String(pageSize));
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const parsed = ListResponseSchema.safeParse(await this.request(url.toString(), { method: "GET" }));
      if (!parsed.success) throw new GoogleHealthError(`Unexpected reconcile response for ${dataType}`);
      out.push(...parsed.data.dataPoints);
      pageToken = parsed.data.nextPageToken;
      pages++;
    } while (pageToken && pages < maxPages);
    return out;
  }

  /**
   * Physical-time intraday aggregate query (`:rollUp`), returning reverse-chronological
   * windows (e.g. 5-minute heart-rate buckets across up to 14 days in a single call).
   */
  async rollUp(
    dataType: string,
    range: { start: Date; end: Date },
    windowSeconds: number,
    pageSize = 5000,
  ): Promise<Record<string, unknown>[]> {
    const url = new URL(`${this.parent(dataType)}:rollUp`, this.baseUrl);
    const body = {
      range: { startTime: range.start.toISOString(), endTime: range.end.toISOString() },
      windowSize: `${Math.max(1, Math.trunc(windowSeconds))}s`,
      pageSize: Math.max(1, Math.min(10_000, Math.trunc(pageSize))),
    };
    const parsed = RollupResponseSchema.safeParse(
      await this.request(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    if (!parsed.success) throw new GoogleHealthError(`Unexpected rollUp response for ${dataType}`);
    return parsed.data.rollupDataPoints;
  }

  /**
   * Daily aggregate query; the only supported path for rollup-only data types.
   * Request body follows the v4 civil-date range shape; verify against the live discovery
   * document (https://health.googleapis.com/$discovery/rest?version=v4) when extending.
   */
  async dailyRollUp(dataType: string, range: { start: Date; end: Date }): Promise<Record<string, unknown>[]> {
    const url = new URL(`${this.parent(dataType)}:dailyRollUp`, this.baseUrl);
    const civil = (d: Date) => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
    const body = { range: { start: { date: civil(range.start) }, end: { date: civil(range.end) } } };
    const parsed = RollupResponseSchema.safeParse(
      await this.request(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    if (!parsed.success) throw new GoogleHealthError(`Unexpected rollup response for ${dataType}`);
    return parsed.data.rollupDataPoints;
  }
}
