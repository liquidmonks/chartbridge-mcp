import { describe, expect, it } from "vitest";
import { GoogleHealthClient, dataTypeField, listFilter } from "../src/adapters/google-health/client.js";
import { GoogleHealthAdapter } from "../src/adapters/google-health/adapter.js";
import { GOOGLE_HEALTH_READ_SCOPES, ROLLUP_ONLY_DATA_TYPES, isRollupOnly } from "../src/adapters/google-health/scopes.js";
import { fixture, mockFetch, TEST_NOW } from "./helpers.js";

const data = fixture<Record<string, unknown>>("google-health/data-points.json");
const routes = [
  (url: URL) => {
    const m = /\/v4\/users\/me\/dataTypes\/([a-z-]+)\/dataPoints$/.exec(url.pathname);
    return m && data[m[1]!] ? { json: data[m[1]!] } : undefined;
  },
];
const token = async () => "synthetic-google-token";

describe("Google Health v4 client", () => {
  it("targets health.googleapis.com/v4 with a time-range filter", async () => {
    const { fetch, calls } = mockFetch(routes);
    const client = new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch });
    await client.listDataPoints("heart-rate", { start: new Date("2026-12-01T00:00:00Z"), end: TEST_NOW });
    const url = new URL(calls[0]!.url);
    expect(url.origin).toBe("https://health.googleapis.com");
    expect(url.pathname).toBe("/v4/users/me/dataTypes/heart-rate/dataPoints");
    expect(url.searchParams.get("filter")).toContain('heart_rate.sample_time.physical_time >= "2026-12-01T00:00:00.000Z"');
    expect(calls[0]!.method).toBe("GET");
  });

  it("includes Google's structured error status/message (no body data) in failures", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { status: "FAILED_PRECONDITION", message: "The account is not linked to Google Health.", details: [{ secret: "x" }] } }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })) as unknown as typeof fetch;
    const client = new GoogleHealthClient({ getAccessToken: token, fetchImpl });
    await expect(client.listDataPoints("steps", { start: TEST_NOW, end: TEST_NOW })).rejects.toThrow(
      /HTTP 400\): FAILED_PRECONDITION The account is not linked to Google Health\./,
    );
  });

  it("refuses :list for every rollup-only data type without calling the network", async () => {
    const { fetch, calls } = mockFetch([]);
    const client = new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch });
    for (const t of ROLLUP_ONLY_DATA_TYPES) {
      expect(isRollupOnly(t)).toBe(true);
      await expect(client.listDataPoints(t, { start: TEST_NOW, end: TEST_NOW })).rejects.toThrow(/rollup-only/);
    }
    expect(calls).toHaveLength(0);
  });

  it("uses :dailyRollUp for rollup-only types", async () => {
    const { fetch, calls } = mockFetch([
      (url) => (url.pathname.endsWith("/floors/dataPoints:dailyRollUp") ? { json: { rollupDataPoints: [{ floors: { count: 3 } }] } } : undefined),
    ]);
    const client = new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch });
    const out = await client.dailyRollUp("floors", { start: new Date("2026-12-01T00:00:00Z"), end: TEST_NOW });
    expect(out).toHaveLength(1);
    expect(JSON.parse(calls[0]!.body!).range.start.date).toEqual({ year: 2026, month: 12, day: 1 });
  });

  it("follows nextPageToken", async () => {
    let n = 0;
    const { fetch, calls } = mockFetch([
      () => (n++ === 0 ? { json: { dataPoints: [], nextPageToken: "p2" } } : { json: { dataPoints: [] } }),
    ]);
    await new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }).listDataPoints("steps", { start: TEST_NOW, end: TEST_NOW });
    expect(calls).toHaveLength(2);
    expect(new URL(calls[1]!.url).searchParams.get("pageToken")).toBe("p2");
  });

  it("validates data type ids", async () => {
    const client = new GoogleHealthClient({ getAccessToken: token, fetchImpl: mockFetch([]).fetch });
    await expect(client.listDataPoints("../../evil", { start: TEST_NOW, end: TEST_NOW })).rejects.toThrow(/Invalid data type/);
    expect(dataTypeField("daily-resting-heart-rate")).toBe("dailyRestingHeartRate");
  });
});

describe("listFilter (per Google's filter record kinds)", () => {
  const range = { start: new Date("2026-11-19T12:00:00Z"), end: new Date("2026-12-19T12:00:00Z") };
  it.each([
    ["heart-rate", 'heart_rate.sample_time.physical_time >= "2026-11-19T12:00:00.000Z" AND heart_rate.sample_time.physical_time < "2026-12-19T12:00:00.000Z"'],
    ["oxygen-saturation", 'oxygen_saturation.sample_time.physical_time >= "2026-11-19T12:00:00.000Z" AND oxygen_saturation.sample_time.physical_time < "2026-12-19T12:00:00.000Z"'],
    ["weight", 'weight.sample_time.physical_time >= "2026-11-19T12:00:00.000Z" AND weight.sample_time.physical_time < "2026-12-19T12:00:00.000Z"'],
    ["daily-resting-heart-rate", 'daily_resting_heart_rate.date >= "2026-11-19" AND daily_resting_heart_rate.date < "2026-12-20"'],
    ["sleep", 'sleep.interval.end_time >= "2026-11-19T12:00:00.000Z" AND sleep.interval.end_time < "2026-12-19T12:00:00.000Z"'],
    ["steps", 'steps.interval.start_time >= "2026-11-19T12:00:00.000Z" AND steps.interval.start_time < "2026-12-19T12:00:00.000Z"'],
  ])("%s uses the supported snake_case field", (dataType, expected) => {
    expect(listFilter(dataType, range)).toBe(expected);
  });
});

describe("GoogleHealthAdapter", () => {
  it("normalizes synthetic vitals (HR, resting HR, SpO2, weight kg, sleep minutes, steps)", async () => {
    const { fetch } = mockFetch(routes);
    const adapter = new GoogleHealthAdapter({
      client: new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }),
      grantedScopes: [...GOOGLE_HEALTH_READ_SCOPES],
      now: () => TEST_NOW,
    });
    const { records, warnings } = await adapter.fetchAll();
    expect(warnings).toEqual([]);
    const byType: Record<string, typeof records.vitals | undefined> = {};
    for (const v of records.vitals) (byType[v.type] ??= []).push(v);
    expect(byType["heart-rate"]?.map((v) => v.value).sort()).toEqual([61, 74]);
    expect(byType["resting-heart-rate"]?.[0]).toMatchObject({ value: 58, effectiveDate: "2026-12-13" });
    expect(byType.spo2?.[0]?.value).toBe(97.5);
    expect(byType.weight?.[0]).toMatchObject({ value: 72.3, unit: "kg" });
    expect(byType.sleep?.[0]).toMatchObject({ value: 450, unit: "min" });
    expect(byType.steps).toHaveLength(1); // unknown shape skipped
    expect(byType.steps?.[0]?.value).toBe(8421);
    expect(records.vitals.every((v) => v.attribution.source === "google-health")).toBe(true);
  });

  it("skips data types whose scope was not granted", async () => {
    const { fetch, calls } = mockFetch(routes);
    const adapter = new GoogleHealthAdapter({
      client: new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }),
      grantedScopes: [GOOGLE_HEALTH_READ_SCOPES[2]], // sleep only
      now: () => TEST_NOW,
    });
    const { records, warnings } = await adapter.fetchAll();
    expect(records.vitals.map((v) => v.type)).toEqual(["sleep"]);
    expect(calls).toHaveLength(1);
    expect(warnings.length).toBe(5);
  });

  it("skips a data type Google rejects as INVALID_ARGUMENT and keeps syncing the rest", async () => {
    const { fetch } = mockFetch([
      (url) =>
        url.pathname.endsWith("/dataTypes/sleep/dataPoints")
          ? { status: 400, json: { error: { status: "INVALID_ARGUMENT", message: "Invalid filter data type restriction." } } }
          : undefined,
      ...routes,
    ]);
    const adapter = new GoogleHealthAdapter({
      client: new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }),
      grantedScopes: [...GOOGLE_HEALTH_READ_SCOPES],
      now: () => TEST_NOW,
    });
    const { records, warnings } = await adapter.fetchAll();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^Skipped sleep: .*INVALID_ARGUMENT/);
    expect(records.vitals.some((v) => v.type === "sleep")).toBe(false);
    expect(records.vitals.some((v) => v.type === "heart-rate")).toBe(true);
  });
});
