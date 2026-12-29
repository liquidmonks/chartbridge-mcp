import { describe, expect, it } from "vitest";
import { GoogleHealthAdapter } from "../src/adapters/google-health/adapter.js";
import { GoogleHealthClient } from "../src/adapters/google-health/client.js";
import { GOOGLE_HEALTH_READ_SCOPES } from "../src/adapters/google-health/scopes.js";
import { emptyRecords, type Vital } from "../src/adapters/types.js";
import { buildLiveVitalsSnapshot, type ToolContext } from "../src/mcp/tools.js";
import { HealthCache } from "../src/storage/db.js";
import { createCoalescedLiveSyncRunner } from "../src/sync/sync.js";
import { renderDashboardHtml } from "../src/web/dashboard.js";
import { mockFetch } from "./helpers.js";
import { TEST_KEY } from "./seed.js";

const token = async () => "synthetic-google-token";

function makeHrVital(
  id: string,
  bpm: number,
  effectiveDate: string,
  isRollup = false,
  minMax?: { min: number; max: number },
): Vital {
  return {
    id,
    type: "heart-rate",
    label: "Heart rate",
    value: bpm,
    unit: "beats/min",
    effectiveDate,
    effectiveEnd: isRollup ? new Date(Date.parse(effectiveDate) + 300_000).toISOString() : undefined,
    details: isRollup
      ? { rollupWindow: "5m", avgBpm: bpm, minBpm: minMax?.min ?? bpm, maxBpm: minMax?.max ?? bpm }
      : undefined,
    codes: [],
    attribution: {
      source: "google-health",
      sourceRef: isRollup ? "users/me/dataTypes/heart-rate:rollUp" : "users/me/dataTypes/heart-rate",
      fetchedAt: "2026-12-29T18:00:00.000Z",
    },
  };
}

describe("CB-007 regressions — heart-rate recency & merge protection", () => {
  it("aligns 5m heart-rate rollUp start to 5-minute UTC boundaries and fetches raw HR beyond 2 hours", async () => {
    const now = new Date("2026-12-29T16:53:33.978Z");
    const fiveHoursAgo = "2026-12-29T11:40:15.000Z";
    const { fetch, calls } = mockFetch([
      (url) =>
        url.pathname.endsWith("/dataTypes/heart-rate/dataPoints:rollUp")
          ? {
              json: {
                rollupDataPoints: [
                  {
                    startTime: "2026-12-29T11:40:00.000Z",
                    endTime: "2026-12-29T11:45:00.000Z",
                    heartRate: { beatsPerMinuteAvg: 78, beatsPerMinuteMin: 72, beatsPerMinuteMax: 85 },
                  },
                ],
              },
            }
          : url.pathname.endsWith("/dataTypes/heart-rate/dataPoints:reconcile")
            ? {
                json: {
                  dataPoints: [
                    {
                      dataPointName: "users/me/dataTypes/heart-rate/dataPoints/raw-5h",
                      heartRate: {
                        beatsPerMinute: 82,
                        sampleTime: { physicalTime: fiveHoursAgo },
                      },
                    },
                  ],
                },
              }
            : url.pathname.endsWith("/dataTypes/heart-rate/dataPoints")
              ? { json: { dataPoints: [] } }
              : undefined,
    ]);

    const adapter = new GoogleHealthAdapter({
      client: new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }),
      grantedScopes: [...GOOGLE_HEALTH_READ_SCOPES],
      profile: "dahlia",
      lookbackDays: 2,
      dataTypes: ["heart-rate"],
      rollupDataTypes: [],
      now: () => now,
    });

    const res = await adapter.fetchAll();

    // 1. Rollup startTime must be aligned to a clean 5-minute UTC boundary (no :33.978Z drift).
    const rollupCall = calls.find((c) => c.url.endsWith("/dataTypes/heart-rate/dataPoints:rollUp"));
    expect(rollupCall).toBeDefined();
    const rollupStartMs = Date.parse(JSON.parse(rollupCall!.body!).range.startTime);
    expect(rollupStartMs % 300_000).toBe(0);

    // 2. Raw heart-rate filter must look back >= 48h (aligned window), NOT clip at 2 hours ago (14:53Z).
    const reconcileCall = calls.find((c) => c.url.includes("/dataTypes/heart-rate/dataPoints:reconcile"));
    expect(reconcileCall).toBeDefined();
    const filter = new URL(reconcileCall!.url).searchParams.get("filter") ?? "";
    const matchLo = />= "([^"]+)"/.exec(filter);
    expect(matchLo).not.toBeNull();
    expect(Date.parse(matchLo![1]!)).toBeLessThanOrEqual(Date.parse(fiveHoursAgo));

    // 3. Raw 5-hour-old reading must be preserved alongside the rollup bucket.
    expect(res.records.vitals.some((v) => v.effectiveDate === fiveHoursAgo && v.value === 82)).toBe(true);
  });

  it("bridges fresh :list readings newer than :reconcile lag for heart-rate and steps without duplicating reconciled span", async () => {
    const now = new Date("2026-12-29T16:00:00.000Z");
    const { fetch } = mockFetch([
      (url) =>
        url.pathname.endsWith("/dataTypes/heart-rate/dataPoints:rollUp")
          ? { json: { rollupDataPoints: [] } }
          : url.pathname.endsWith("/dataTypes/heart-rate/dataPoints:reconcile")
            ? {
                json: {
                  dataPoints: [
                    {
                      dataPointName: "users/me/dataTypes/heart-rate/dataPoints/rec-1",
                      heartRate: { beatsPerMinute: 76, sampleTime: { physicalTime: "2026-12-29T14:25:27.000Z" } },
                    },
                  ],
                },
              }
            : url.pathname.endsWith("/dataTypes/heart-rate/dataPoints")
              ? {
                  json: {
                    dataPoints: [
                      // Fresh reading not yet emitted by :reconcile
                      {
                        name: "users/me/dataTypes/heart-rate/dataPoints/list-fresh",
                        dataSource: { platform: "FITBIT", device: { displayName: "Google Pixel Watch 2" } },
                        heartRate: { beatsPerMinute: 88, sampleTime: { physicalTime: "2026-12-29T15:48:10.000Z" } },
                      },
                      // Duplicate timestamp inside the reconciled span — must NOT double-insert
                      {
                        name: "users/me/dataTypes/heart-rate/dataPoints/list-dup",
                        dataSource: { platform: "FITBIT", device: { displayName: "Google Pixel Watch 2" } },
                        heartRate: { beatsPerMinute: 77, sampleTime: { physicalTime: "2026-12-29T14:25:27.000Z" } },
                      },
                    ],
                  },
                }
              : url.pathname.endsWith("/dataTypes/steps/dataPoints:reconcile")
                ? {
                    json: {
                      dataPoints: [
                        {
                          dataPointName: "users/me/dataTypes/steps/dataPoints/steps-rec",
                          steps: {
                            count: 120,
                            interval: { startTime: "2026-12-29T14:24:00.000Z", endTime: "2026-12-29T14:25:00.000Z" },
                          },
                        },
                      ],
                    },
                  }
                : url.pathname.endsWith("/dataTypes/steps/dataPoints")
                  ? {
                      json: {
                        dataPoints: [
                          // Newer unreconciled step interval (15:26Z > 14:25Z)
                          {
                            name: "users/me/dataTypes/steps/dataPoints/steps-fresh",
                            steps: {
                              count: 64,
                              interval: { startTime: "2026-12-29T15:25:00.000Z", endTime: "2026-12-29T15:26:00.000Z" },
                            },
                          },
                          // Overlapping interval inside reconciled span — must NOT double-count
                          {
                            name: "users/me/dataTypes/steps/dataPoints/steps-overlap",
                            steps: {
                              count: 120,
                              interval: { startTime: "2026-12-29T14:24:00.000Z", endTime: "2026-12-29T14:25:00.000Z" },
                            },
                          },
                        ],
                      },
                    }
                  : undefined,
    ]);

    const adapter = new GoogleHealthAdapter({
      client: new GoogleHealthClient({ getAccessToken: token, fetchImpl: fetch }),
      grantedScopes: [...GOOGLE_HEALTH_READ_SCOPES],
      profile: "dahlia",
      lookbackDays: 2,
      dataTypes: ["heart-rate", "steps"],
      rollupDataTypes: [],
      now: () => now,
    });

    const { records } = await adapter.fetchAll();
    const hrs = records.vitals.filter((v) => v.type === "heart-rate");
    expect(hrs).toHaveLength(2);
    const newestHr = hrs.find((v) => v.effectiveDate === "2026-12-29T15:48:10.000Z");
    expect(newestHr?.value).toBe(88);
    expect(newestHr?.details?.sourceDevice).toBe("Google Pixel Watch 2");

    const steps = records.vitals.filter((v) => v.type === "steps");
    expect(steps).toHaveLength(2);
    expect(steps.reduce((acc, s) => acc + (s.value ?? 0), 0)).toBe(184);
  });

  it("prevents mergeSource from wiping raw heart-rate rows via 7-day rollups or overwriting newer readings with lagged syncs", () => {
    const cache = new HealthCache({ path: ":memory:", key: TEST_KEY, ttlHours: 0 });
    try {
      // 1. Seed a fresh raw reading from 12 minutes ago (21:48Z) plus an older raw reading (18:00Z).
      const recentRaw = makeHrVital("google:raw-recent", 94, "2026-12-28T21:48:00.000Z", false);
      const afternoonRaw = makeHrVital("google:raw-18h", 81, "2026-12-28T18:00:00.000Z", false);
      cache.mergeSource(
        {
          source: "google-health",
          profile: "dahlia",
          records: { ...emptyRecords(), vitals: [recentRaw, afternoonRaw] },
          grantedScopes: [],
          warnings: [],
        },
        "dahlia",
      );

      // 2. Subsequent sync brings 7-day rollups ending at 08:43 AM (14:43Z) and ZERO raw readings.
      //    Must NOT delete the newer 21:48Z or 18:00Z raw readings!
      const oldRollup1 = makeHrVital("google:heart-rate-rollup:2026-12-22T14:40:00Z", 70, "2026-12-22T14:40:00.000Z", true);
      const oldRollup2 = makeHrVital("google:heart-rate-rollup:2026-12-28T14:40:00Z", 115, "2026-12-28T14:40:00.000Z", true);
      cache.mergeSource(
        {
          source: "google-health",
          profile: "dahlia",
          records: { ...emptyRecords(), vitals: [oldRollup1, oldRollup2] },
          grantedScopes: [],
          warnings: [],
        },
        "dahlia",
      );

      const vitalsAfter = cache.getAll("dahlia").vitals.filter((v) => v.type === "heart-rate");
      const ids = vitalsAfter.map((v) => v.id);
      expect(ids).toContain("google:raw-recent");
      expect(ids).toContain("google:raw-18h");

      const ctx: ToolContext = { reader: cache, now: () => new Date("2026-12-28T22:00:00.000Z") };
      const snap = buildLiveVitalsSnapshot(ctx, 0, 0, "dahlia");
      expect(snap.latestHeartRate).toMatchObject({ value: 94, timestamp: "2026-12-28T21:48:00.000Z" });
    } finally {
      cache.close();
    }
  });

  it("coalesces concurrent live sync requests per profile so callers await the in-flight sync instead of reading stale cache", async () => {
    let latestCachedBpm = 115;
    let upstreamCalls = 0;

    const runLiveSync = createCoalescedLiveSyncRunner(async (prof) => {
      upstreamCalls += 1;
      await new Promise((r) => setTimeout(r, 40));
      latestCachedBpm = 86;
      return [{ source: "google-health" as const, profile: prof, ok: true, warnings: [], counts: { vitals: 1 } }];
    });

    const [first, second] = await Promise.all([
      runLiveSync("dahlia").then((s) => ({ summaries: s, seenBpm: latestCachedBpm })),
      runLiveSync("dahlia").then((s) => ({ summaries: s, seenBpm: latestCachedBpm })),
    ]);

    expect(upstreamCalls).toBe(1);
    expect(first.seenBpm).toBe(86);
    expect(second.seenBpm).toBe(86);
    expect(second.summaries).toHaveLength(1);
  });

  it("preserves full-day intraday HR curve when raw tail exceeds 120 points and prefers raw BPM on timestamp ties", () => {
    const cache = new HealthCache({ path: ":memory:", key: TEST_KEY, ttlHours: 0 });
    try {
      const vitals: Vital[] = [];
      // 72 5-minute rollup buckets across 6 hours earlier today (08:00Z .. 13:55Z)
      for (let i = 0; i < 72; i++) {
        const ts = new Date(Date.parse("2026-12-29T08:00:00.000Z") + i * 300_000).toISOString();
        vitals.push(makeHrVital(`rollup-${i}`, 70 + (i % 10), ts, true, { min: 54, max: 132 }));
      }
      // 180 1-second raw readings in the last 3 minutes (14:22:01Z .. 14:25:00Z)
      for (let s = 1; s <= 180; s++) {
        const ts = new Date(Date.parse("2026-12-29T14:22:00.000Z") + s * 1000).toISOString();
        vitals.push(makeHrVital(`raw-${s}`, 84, ts, false));
      }
      // Also a rollup bucket at the exact same timestamp as the newest raw sample (14:25:00.000Z)
      vitals.push(makeHrVital("rollup-tie", 79, "2026-12-29T14:25:00.000Z", true, { min: 75, max: 85 }));

      cache.replaceSource(
        { source: "google-health", profile: "dahlia", records: { ...emptyRecords(), vitals }, grantedScopes: [], warnings: [] },
        "dahlia",
      );

      const snap = buildLiveVitalsSnapshot(
        { reader: cache, now: () => new Date("2026-12-29T14:26:00.000Z") },
        0,
        0,
        "dahlia",
      );

      // Tie-break: exact raw 84 bpm beats rollup average 79 bpm at 14:25:00.000Z
      expect(snap.latestHeartRate?.value).toBe(84);
      // Rollup minBpm/maxBpm preserved in today's range
      expect(snap.todayHeartRate.min).toBe(54);
      expect(snap.todayHeartRate.max).toBe(132);
      // Chart points must still start from earlier today (08:00Z), not just 14:23Z!
      expect(snap.todayHeartRate.points.length).toBeLessThanOrEqual(120);
      expect(snap.todayHeartRate.points[0]?.time).toBe("2026-12-29T08:00:00.000Z");
      expect(snap.todayHeartRate.points.at(-1)?.time).toBe("2026-12-29T14:25:00.000Z");
    } finally {
      cache.close();
    }
  });
});

describe("CB-007 regressions — 7-day history detail modal scroll & isolation", () => {
  it("uses native top-layer <dialog> with overscroll containment, sticky header, scoped range buttons, and no fixed-bg repaint trap", () => {
    const html = renderDashboardHtml("https://chartbridge.access.ly/mcp", { showSignOut: true });

    // 1. Native <dialog> without redundant role="dialog"/aria-modal wrapper div
    expect(html).toContain('<dialog class="detail-dialog" id="detail-modal" aria-labelledby="detail-modal-title">');
    expect(html).not.toContain('id="detail-modal-backdrop"');

    // 2. Scroll containment per Modern Web Guidance (both dialog:modal and dialog::backdrop)
    expect(html).toMatch(/dialog\.detail-dialog:modal\s*\{[^}]*overscroll-behavior:\s*contain/);
    expect(html).toMatch(/dialog\.detail-dialog::backdrop\s*\{[^}]*overflow:\s*hidden;[^}]*overscroll-behavior:\s*contain/);
    expect(html).not.toContain("background-attachment: fixed");

    // 3. Overview range buttons are scoped so modal 7d button never fires /api/overview?days=NaN
    expect(html).toContain('id="overview-range-group"');
    expect(html).toContain('#overview-range-group .range-btn');
    expect(html).not.toContain('document.querySelectorAll(".range-btn")');

    // 4. Explicit no-store fetch and URL profile persistence across reloads
    expect(html).toContain('cache: "no-store"');
    expect(html).toContain("history.replaceState");
  });
});
