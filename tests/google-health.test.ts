import { describe, expect, it } from "vitest";
import { GoogleHealthClient, dataTypeField, listFilter } from "../src/adapters/google-health/client.js";
import { GoogleHealthAdapter } from "../src/adapters/google-health/adapter.js";
import { GOOGLE_HEALTH_READ_SCOPES, ROLLUP_ONLY_DATA_TYPES, isRollupOnly } from "../src/adapters/google-health/scopes.js";
import { fixture, mockFetch, TEST_NOW } from "./helpers.js";

const data = fixture<Record<string, unknown>>("google-health/data-points.json");
const routes = [
  (url: URL) => {
    const m = /\/v4\/users\/me\/dataTypes\/([a-z-]+)\/dataPoints(?::reconcile)?$/.exec(url.pathname);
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
    ["exercise", 'exercise.interval.civil_start_time >= "2026-11-19T12:00:00" AND exercise.interval.civil_start_time < "2026-12-19T12:00:00"'],
    ["daily-heart-rate-variability", 'daily_heart_rate_variability.date >= "2026-11-19" AND daily_heart_rate_variability.date < "2026-12-20"'],
    ["daily-respiratory-rate", 'daily_respiratory_rate.date >= "2026-11-19" AND daily_respiratory_rate.date < "2026-12-20"'],
    ["daily-heart-rate-zones", 'daily_heart_rate_zones.date >= "2026-11-19" AND daily_heart_rate_zones.date < "2026-12-20"'],
  ])("%s uses the supported snake_case field", (dataType, expected) => {
    expect(listFilter(dataType, range)).toBe(expected);
  });
});

describe("GoogleHealthAdapter", () => {
  const fullRoutes = [
    ...routes,
    (url: URL) => (/\/dataPoints(?::reconcile)?$/.test(url.pathname) ? { json: { dataPoints: [] } } : undefined),
    (url: URL) =>
      url.pathname.endsWith("/dataTypes/total-calories/dataPoints:dailyRollUp")
        ? { json: { rollupDataPoints: [{ date: { year: 2026, month: 12, day: 13 }, totalCalories: { kcalSum: 2240 } }] } }
        : url.pathname.endsWith("/dataTypes/active-minutes/dataPoints:dailyRollUp")
          ? { json: { rollupDataPoints: [{ date: { year: 2026, month: 12, day: 13 }, activeMinutes: { activeMinutesSum: 38 } }] } }
          : url.pathname.endsWith("/dataTypes/floors/dataPoints:dailyRollUp")
            ? { json: { rollupDataPoints: [{ date: { year: 2026, month: 12, day: 13 }, floors: { countSum: 11 } }] } }
            : /\/dataPoints:(?:dailyRollUp|rollUp)$/.test(url.pathname)
              ? { json: { rollupDataPoints: [] } }
              : undefined,
  ];

  it("normalizes synthetic vitals and dailyRollUp metrics (HR, resting HR, SpO2, weight, sleep, steps, calories, active minutes, floors)", async () => {
    const { fetch } = mockFetch(fullRoutes);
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
    expect(byType.weight?.[0]).toMatchObject({ value: 159.4, unit: "lbs" });
    expect(byType.sleep?.[0]).toMatchObject({ value: 450, unit: "min" });
    expect(byType.steps).toHaveLength(1); // unknown shape skipped
    expect(byType.steps?.[0]?.value).toBe(8421);
    expect(byType.calories?.[0]).toMatchObject({ value: 2240, unit: "calories", effectiveDate: "2026-12-13" });
    expect(byType["active-minutes"]?.[0]).toMatchObject({ value: 38, unit: "min" });
    expect(byType.floors?.[0]).toMatchObject({ value: 11, unit: "floors" });
    expect(records.vitals.every((v) => v.attribution.source === "google-health")).toBe(true);
  });

  it("maps 5-minute physical heart-rate rollUp windows alongside raw readings", async () => {
    const { fetch } = mockFetch([
      (url) =>
        url.pathname.endsWith("/dataTypes/heart-rate/dataPoints:rollUp")
          ? {
              json: {
                rollupDataPoints: [
                  {
                    startTime: "2026-12-19T10:00:00Z",
                    endTime: "2026-12-19T10:05:00Z",
                    heartRate: { beatsPerMinuteAvg: 76.4, beatsPerMinuteMin: 71, beatsPerMinuteMax: 84 },
                  },
                ],
              },
            }
          : undefined,
      ...fullRoutes,
    ]);
    const adapter = new GoogleHealthAdapter({
      client: new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }),
      grantedScopes: [...GOOGLE_HEALTH_READ_SCOPES],
      dataTypes: ["heart-rate"],
      rollupDataTypes: [],
      now: () => TEST_NOW,
    });
    const { records } = await adapter.fetchAll();
    const rollupVital = records.vitals.find((v) => v.id === "google:heart-rate-rollup:2026-12-19T10:00:00Z");
    expect(rollupVital).toMatchObject({
      type: "heart-rate",
      value: 76.4,
      unit: "beats/min",
      effectiveDate: "2026-12-19T10:00:00Z",
      effectiveEnd: "2026-12-19T10:05:00Z",
      details: { rollupWindow: "5m", avgBpm: 76.4, minBpm: 71, maxBpm: 84 },
    });
  });

  it("skips data types whose scope was not granted", async () => {
    const { fetch, calls } = mockFetch(fullRoutes);
    const adapter = new GoogleHealthAdapter({
      client: new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }),
      grantedScopes: [GOOGLE_HEALTH_READ_SCOPES[2]], // sleep only
      now: () => TEST_NOW,
    });
    const { records, warnings } = await adapter.fetchAll();
    expect(records.vitals.map((v) => v.type)).toEqual(["sleep"]);
    expect(calls).toHaveLength(1);
    expect(warnings.length).toBe(16);
  });

  it("skips a data type Google rejects as INVALID_ARGUMENT and keeps syncing the rest", async () => {
    const { fetch } = mockFetch([
      (url) =>
        url.pathname.endsWith("/dataTypes/sleep/dataPoints:reconcile")
          ? { status: 400, json: { error: { status: "INVALID_ARGUMENT", message: "Invalid filter data type restriction." } } }
          : undefined,
      ...fullRoutes,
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

  it("queries sleep via :reconcile with pageSize<=25 and preserves dataPointName IDs", async () => {
    const { fetch, calls } = mockFetch(fullRoutes);
    const adapter = new GoogleHealthAdapter({
      client: new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }),
      grantedScopes: [GOOGLE_HEALTH_READ_SCOPES[2]], // sleep only
      now: () => TEST_NOW,
    });
    await adapter.fetchAll();
    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe("/v4/users/me/dataTypes/sleep/dataPoints:reconcile");
    expect(url.searchParams.get("pageSize")).toBe("25");
  });

  it("extracts sleep efficiency, time in bed, latency, short awakenings, and restorative stages (CB-005)", async () => {
    const { mapDataPoint } = await import("../src/adapters/google-health/mapper.js");
    const vital = mapDataPoint(
      "sleep",
      {
        dataPointName: "users/me/dataTypes/sleep/dataPoints/sleep-cb005",
        sleep: {
          interval: {
            startTime: "2026-12-26T23:00:00Z",
            endTime: "2026-12-27T07:00:00Z",
          },
          type: "STAGES",
          metadata: { mainSleep: true, stagesStatus: "SUCCEEDED", processed: true },
          summary: {
            minutesInSleepPeriod: "480",
            minutesAsleep: "432",
            minutesAwake: "48",
            minutesToFallAsleep: "12",
            minutesAfterWakeUp: "6",
            stagesSummary: [
              { type: "DEEP", minutes: "90", count: "4" },
              { type: "LIGHT", minutes: "242", count: "18" },
              { type: "REM", minutes: "100", count: "5" },
              { type: "AWAKE", minutes: "48", count: "3" },
            ],
          },
          stages: [
            { type: "LIGHT", startTime: "2026-12-26T23:00:00Z", endTime: "2026-12-26T23:25:00Z" },
            { type: "DEEP", startTime: "2026-12-26T23:25:00Z", endTime: "2026-12-27T00:55:00Z" },
            { type: "AWAKE", startTime: "2026-12-27T02:00:00Z", endTime: "2026-12-27T02:15:00Z" },
            { type: "REM", startTime: "2026-12-27T03:00:00Z", endTime: "2026-12-27T04:40:00Z" },
          ],
          shortAwakenings: [
            { type: "AWAKE", startTime: "2026-12-27T01:10:00Z", endTime: "2026-12-27T01:12:00Z" },
            { type: "AWAKE", startTime: "2026-12-27T04:50:00Z", endTime: "2026-12-27T04:51:30Z" },
          ],
          outOfBedSegments: [
            { startTime: "2026-12-27T02:02:00Z", endTime: "2026-12-27T02:07:00Z" },
          ],
        },
      },
      "2026-12-27T12:00:00Z",
    );

    expect(vital).toBeDefined();
    expect(vital!.id).toBe("google:users/me/dataTypes/sleep/dataPoints/sleep-cb005");
    expect(vital!.value).toBe(432);
    expect(vital!.unit).toBe("min");
    expect(vital!.details).toMatchObject({
      sleepType: "STAGES",
      stagesStatus: "SUCCEEDED",
      minutesAsleep: 432,
      minutesInBed: 480,
      minutesInSleepPeriod: 480,
      minutesAwake: 48,
      sleepEfficiencyPercent: 90,
      minutesToFallAsleep: 12,
      minutesAfterWakeUp: 6,
      awakeCount: 1,
      fullAwakeningsCount: 1,
      shortAwakeningsCount: 2,
      shortAwakeningsMinutes: 3.5,
      restorativeMinutes: 190,
      restorativePercent: 44,
      timeToFirstDeepOrRemMinutes: 25,
      outOfBedCount: 1,
      mainSleep: true,
    });
  });
});

