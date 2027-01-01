import { describe, expect, it } from "vitest";
import { mapObservation } from "../src/adapters/epic-fhir/mapper.js";
import { mapDataPoint, mapRollupDataPoint } from "../src/adapters/google-health/mapper.js";
import { createSyntheticDemoContext } from "../src/assistant/demo.js";
import { buildProfileDossier } from "../src/assistant/dossier.js";
import { buildDeterministicMarlowReply } from "../src/assistant/marlow.js";
import { runTool } from "../src/mcp/tools.js";
import { HealthCache } from "../src/storage/db.js";
import {
  compactHeightFromInches,
  convertMeasurementToEnglish,
  describeVitalInPlainEnglish,
  normalizeVitalToEnglishUnits,
  speakHeightFromInches,
  speakMinutes,
  speakTimes,
} from "../src/units-and-prose.js";
import { renderDashboardHtml } from "../src/web/dashboard.js";
import { TEST_NOW } from "./helpers.js";

describe("100% English (US customary) unit normalization & friendly doctor prose", () => {
  const at = TEST_NOW.toISOString();

  it("spells out durations, wake counts, and heights like a warm human speaking to a child", () => {
    expect(speakMinutes(0)).toBe("less than a minute");
    expect(speakMinutes(50)).toBe("50 minutes");
    expect(speakMinutes(60)).toBe("1 hour");
    expect(speakMinutes(72)).toBe("1 hour and 12 minutes");
    expect(speakMinutes(499)).toBe("8 hours and 19 minutes");

    expect(speakTimes(1)).toBe("once");
    expect(speakTimes(2)).toBe("twice");
    expect(speakTimes(4)).toBe("4 times");

    expect(speakHeightFromInches(70)).toBe("5 feet 10 inches");
    expect(compactHeightFromInches(70)).toBe("5 ft 10 in");
  });

  it("converts all metric measurements from Epic FHIR and Google Health into English units", () => {
    expect(convertMeasurementToEnglish(72.5, "kg", "weight")).toEqual({ value: 159.8, unit: "lbs" });
    expect(convertMeasurementToEnglish(72300, "g", "weight")).toEqual({ value: 159.4, unit: "lbs" });
    expect(convertMeasurementToEnglish(177.8, "cm", "height")).toEqual({ value: 70, unit: "in" });
    expect(convertMeasurementToEnglish(37, "Cel", "body-temperature")).toEqual({ value: 98.6, unit: "°F" });
    expect(convertMeasurementToEnglish(4800, "m", "distance")).toEqual({ value: 2.98, unit: "miles" });
    expect(convertMeasurementToEnglish(5, "km", "distance")).toEqual({ value: 3.11, unit: "miles" });
    expect(convertMeasurementToEnglish(2240, "kcal", "calories")).toEqual({ value: 2240, unit: "calories" });
    expect(convertMeasurementToEnglish(24.2, "kg/m2", "bmi")).toEqual({ value: 24.2, unit: undefined });

    // Google Health distance & workout mappers
    const dist = mapDataPoint(
      "distance",
      {
        name: "users/me/dataTypes/distance/dataPoints/d1",
        distance: {
          interval: { startTime: "2026-12-15T14:00:00Z", endTime: "2026-12-15T14:30:00Z" },
          millimeters: 4_828_032,
        },
      },
      at,
    );
    expect(dist).toMatchObject({ value: 3, unit: "miles" });

    const ex = mapDataPoint(
      "exercise",
      {
        name: "users/me/dataTypes/exercise/dataPoints/e1",
        exercise: {
          interval: { startTime: "2026-12-15T14:00:00Z", endTime: "2026-12-15T14:38:00Z" },
          exerciseType: "RUNNING",
          activeDuration: "2280s",
          metricsSummary: {
            distanceMillimeters: 5_000_000,
            caloriesKcal: 325,
            averageHeartRateBeatsPerMinute: 142,
            maxHeartRateBeatsPerMinute: 168,
          },
        },
      },
      at,
    );
    expect(ex?.details?.distanceMiles).toBe(3.11);
    expect(ex?.details?.distanceMeters).toBeUndefined();

    const cal = mapRollupDataPoint(
      "total-calories",
      { date: { year: 2026, month: 12, day: 15 }, totalCalories: { kcalSum: 2150 } },
      at,
    );
    expect(cal).toMatchObject({ value: 2150, unit: "calories" });

    // Epic Observation mapper converts kg, cm, and Cel automatically
    const epicWt = mapObservation(
      {
        resourceType: "Observation",
        id: "obs-wt",
        effectiveDateTime: "2026-12-10T10:00:00Z",
        code: { coding: [{ system: "http://loinc.org", code: "29463-7", display: "Body weight" }] },
        valueQuantity: { value: 72.5, unit: "kg" },
      },
      at,
    );
    expect(epicWt).toMatchObject({ type: "weight", value: 159.8, unit: "lbs" });

    const epicTemp = mapObservation(
      {
        resourceType: "Observation",
        id: "obs-temp",
        effectiveDateTime: "2026-12-10T10:00:00Z",
        code: { coding: [{ system: "http://loinc.org", code: "8310-5", display: "Body temperature" }] },
        valueQuantity: { value: 37, unit: "Cel" },
      },
      at,
    );
    expect(epicTemp).toMatchObject({ type: "body-temperature", value: 98.6, unit: "°F" });
  });

  it("normalizes pre-existing cached metric rows in SQLite on read without waiting for a re-sync", () => {
    const cache = new HealthCache({ path: ":memory:", encrypt: false, ttlHours: 0 });
    try {
      cache.replaceSource(
        {
          source: "epic-fhir",
          profile: "default",
          records: {
            allergies: [],
            medications: [],
            conditions: [],
            immunizations: [],
            notes: [],
            vitals: [
              {
                id: "legacy-wt",
                type: "weight",
                label: "Body weight",
                value: 80,
                unit: "kg",
                effectiveDate: "2026-12-10T10:00:00Z",
                codes: [],
                attribution: { source: "epic-fhir", sourceRef: "Observation/legacy-wt", fetchedAt: at },
              },
              {
                id: "legacy-ex",
                type: "exercise",
                label: "Exercise (walking)",
                value: 30,
                unit: "min",
                details: { distanceMeters: 3218.688, caloriesKcal: 180 },
                effectiveDate: "2026-12-10T12:00:00Z",
                codes: [],
                attribution: { source: "google-health", sourceRef: "exercise/1", fetchedAt: at },
              },
            ],
          },
          grantedScopes: [],
          warnings: [],
        },
        "default",
      );
      const vitals = cache.getAll("default").vitals;
      const wt = vitals.find((v) => v.id === "legacy-wt")!;
      const ex = vitals.find((v) => v.id === "legacy-ex")!;
      expect(wt).toMatchObject({ value: 176.4, unit: "lbs" });
      expect(ex.details?.distanceMiles).toBe(2);
      expect(ex.details?.distanceMeters).toBeUndefined();
      // Idempotency: calling normalizeVitalToEnglishUnits a second time must NOT double-convert lbs!
      expect(normalizeVitalToEnglishUnits(wt)).toMatchObject({ value: 176.4, unit: "lbs" });
    } finally {
      cache.close();
    }
  });

  it("produces warm, kid-simple spoken sentences for sleep, workouts, and vitals (never 'Awake: 72 (13%)' or '2x')", () => {
    const sleepStory = describeVitalInPlainEnglish({
      id: "s1",
      type: "sleep",
      label: "Sleep duration",
      value: 499,
      unit: "min",
      effectiveDate: "2026-12-31T21:56:00-06:00",
      effectiveEnd: "2027-01-01T07:27:00-06:00",
      codes: [],
      details: {
        minutesAsleep: 499,
        minutesInBed: 571,
        minutesAwake: 72,
        sleepEfficiencyPercent: 87,
        fullAwakeningsCount: 2,
        shortAwakeningsCount: 29,
        stageMinutes: { deep: 50, rem: 90, light: 359, awake: 72 },
      },
      attribution: { source: "google-health", sourceRef: "sleep/1", fetchedAt: at },
    });

    expect(sleepStory).toContain("You were in bed for 9 hours and 31 minutes and slept for 8 hours and 19 minutes");
    expect(sleepStory).toContain("50 minutes of deep recharging sleep");
    expect(sleepStory).toContain("1 hour and 30 minutes of dreaming sleep");
    expect(sleepStory).toContain("awake for 1 hour and 12 minutes in total and woke up all the way twice");
    expect(sleepStory).not.toMatch(/Awake:\s*72|\b2x\b|\b29x\b/);

    // Demo context MCP tools & Marlow replies use 100% English units and conversational phrasing
    const demo = createSyntheticDemoContext(() => TEST_NOW);
    try {
      const dossier = buildProfileDossier(demo.ctx, "default", { timeZone: "America/Chicago" });
      const clinSummary = dossier.clinical.clinicalVitalsSummary.map((v) => `${v.label}: ${v.latest}`).join(" | ");
      expect(clinSummary).toContain("122 over 76");
      expect(clinSummary).toContain("168.4 pounds");
      expect(clinSummary).toContain("5 feet 10 inches");
      expect(clinSummary).toContain("98.6 °F");
      expect(clinSummary).not.toMatch(/\bkg\b|\bcm\b|\bCel\b/);

      const live = runTool("get_live_vitals", demo.ctx, { tzOffsetMinutes: 0 }) as { spokenSummary: string };
      expect(live.spokenSummary).toContain("beats a minute");
      expect(live.spokenSummary).not.toMatch(/\bkcal\b|\b2x\b/);

      const marlow = buildDeterministicMarlowReply(
        demo.ctx,
        { geminiApiKey: undefined, openaiApiKey: undefined, model: undefined, timeZone: "America/Chicago" },
        dossier,
        "How have my sleep, workouts, and clinical vitals looked?",
      );
      expect(marlow.reply).toContain("hours and");
      expect(marlow.reply).toContain("beats a minute");
      expect(marlow.reply).toContain("168.4 pounds");
      expect(marlow.reply).toContain("5 feet 10 inches");
      expect(marlow.reply).not.toMatch(/n=\d|\bkcal\b|\bkg\b/);
    } finally {
      demo.close();
    }

    // Dashboard HTML removes telemetry strings ("cached reading(s)", "Google Health API v4 exposes", "kcal")
    const html = renderDashboardHtml("https://chartbridge.access.ly/mcp", { showSignOut: true });
    expect(html).not.toContain("cached reading(s)");
    expect(html).not.toContain("Google Health API v4 exposes");
    expect(html).not.toContain(" kcal");
    expect(html).toContain("Friendly note about sleep scores:");
    expect(html).toContain("Deep recharging sleep:");
  });
});
