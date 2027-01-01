/**
 * Google Health API v4 DataPoints -> normalized vitals.
 *
 * Each DataPoint carries one camelCase union field named after its data type
 * (e.g. `heartRate` for `heart-rate`). Field extraction is deliberately defensive:
 * unknown shapes are skipped rather than guessed. Shapes are exercised against synthetic
 * fixtures only; validate against a real account before relying on new data types.
 */
import { createHash } from "node:crypto";
import type { Vital, VitalComponent, VitalType } from "../types.js";
import { dataTypeField, type DataPoint } from "./client.js";
import type { RollupOnlyDataType, VitalListDataType } from "./scopes.js";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function num(o: Obj, ...keys: string[]): number | undefined {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return undefined;
}

function civilDate(v: unknown): string | undefined {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  if (!isObj(v)) return undefined;
  const y = num(v, "year");
  const m = num(v, "month");
  const d = num(v, "day");
  if (!y || !m || !d) return undefined;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function sampleTime(o: Obj): string | undefined {
  const st = o.sampleTime;
  if (isObj(st) && typeof st.physicalTime === "string") return st.physicalTime;
  if (typeof o.time === "string") return o.time;
  return undefined;
}

function interval(o: Obj): { start?: string; end?: string } {
  const iv = o.interval;
  if (isObj(iv)) {
    return {
      start: typeof iv.startTime === "string" ? iv.startTime : undefined,
      end: typeof iv.endTime === "string" ? iv.endTime : undefined,
    };
  }
  return {
    start: typeof o.startTime === "string" ? o.startTime : undefined,
    end: typeof o.endTime === "string" ? o.endTime : undefined,
  };
}

function durationMinutes(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return Math.round(v * 10) / 10;
  if (typeof v === "string") {
    const secMatch = /^(\d+(?:\.\d+)?)s$/.exec(v.trim());
    if (secMatch) return Math.round((Number(secMatch[1]) / 60) * 10) / 10;
    if (Number.isFinite(Number(v))) return Math.round(Number(v) * 10) / 10;
  }
  return undefined;
}

function stableId(dataType: string, dp: Obj, when: string): string {
  if (typeof dp.name === "string" && dp.name) return `google:${dp.name}`;
  if (typeof dp.dataPointName === "string" && dp.dataPointName) return `google:${dp.dataPointName}`;
  const h = createHash("sha256").update(`${dataType}|${when}|${JSON.stringify(dp)}`).digest("hex").slice(0, 16);
  return `google:${dataType}:${h}`;
}

function sourceDevice(dp: Obj): string | undefined {
  const ds = isObj(dp.dataSource) ? dp.dataSource : undefined;
  if (!ds) return undefined;
  const dev = isObj(ds.device) ? ds.device : undefined;
  if (dev && typeof dev.displayName === "string" && dev.displayName.trim()) return dev.displayName.trim();
  if (dev && typeof dev.model === "string" && dev.model.trim()) return dev.model.trim();
  if (typeof ds.platform === "string" && ds.platform.trim()) return ds.platform.trim();
  return undefined;
}

const META: Record<VitalListDataType, { type: VitalType; label: string }> = {
  "heart-rate": { type: "heart-rate", label: "Heart rate" },
  "daily-resting-heart-rate": { type: "resting-heart-rate", label: "Resting heart rate" },
  "oxygen-saturation": { type: "spo2", label: "Oxygen saturation" },
  weight: { type: "weight", label: "Body weight" },
  sleep: { type: "sleep", label: "Sleep duration" },
  steps: { type: "steps", label: "Steps" },
  distance: { type: "distance", label: "Distance" },
  exercise: { type: "exercise", label: "Exercise session" },
  "daily-heart-rate-variability": { type: "hrv", label: "Heart rate variability" },
  "daily-respiratory-rate": { type: "respiratory-rate", label: "Respiratory rate" },
  "daily-heart-rate-zones": { type: "heart-rate-zone", label: "Daily HR zones" },
  "body-fat": { type: "body-fat", label: "Body fat" },
};

const ROLLUP_META: Record<RollupOnlyDataType, { type: VitalType; label: string; unit: string }> = {
  floors: { type: "floors", label: "Floors climbed", unit: "floors" },
  "total-calories": { type: "calories", label: "Total calories", unit: "calories" },
  "active-minutes": { type: "active-minutes", label: "Active minutes", unit: "min" },
  "calories-in-heart-rate-zone": { type: "heart-rate-zone", label: "Calories in HR zones", unit: "calories" },
  "time-in-heart-rate-zone": { type: "heart-rate-zone", label: "Time in HR zones", unit: "min" },
};

export function mapDataPoint(dataType: VitalListDataType, dp: DataPoint, fetchedAt: string): Vital | undefined {
  const payload = dp[dataTypeField(dataType)];
  if (!isObj(payload)) return undefined;
  const meta = META[dataType];

  let label = meta.label;
  let value: number | undefined;
  let unit: string | undefined;
  let effectiveDate: string | undefined;
  let effectiveEnd: string | undefined;
  let components: VitalComponent[] | undefined;
  let details: Record<string, unknown> | undefined;

  switch (dataType) {
    case "heart-rate": {
      value = num(payload, "beatsPerMinute", "bpm");
      unit = "beats/min";
      effectiveDate = sampleTime(payload);
      const devName = sourceDevice(dp);
      if (devName) details = { sourceDevice: devName };
      break;
    }
    case "daily-resting-heart-rate":
      value = num(payload, "beatsPerMinute", "bpm");
      unit = "beats/min";
      effectiveDate = civilDate(payload.date);
      break;
    case "oxygen-saturation":
      value = num(payload, "percentage", "percent");
      unit = "%";
      effectiveDate = sampleTime(payload);
      break;
    case "weight": {
      const grams = num(payload, "weightGrams");
      value = grams === undefined ? undefined : Math.round((grams / 1000) * 2.20462262185 * 10) / 10;
      unit = "lbs";
      effectiveDate = sampleTime(payload);
      break;
    }
    case "body-fat":
      value = num(payload, "percentage", "percent");
      unit = "%";
      effectiveDate = sampleTime(payload);
      break;
    case "daily-heart-rate-variability":
      value = num(
        payload,
        "averageHeartRateVariabilityMilliseconds",
        "rootMeanSquareOfSuccessiveDifferencesMilliseconds",
        "dailyRmssd",
        "rmssdMs",
        "milliseconds",
        "ms",
      );
      unit = "ms";
      effectiveDate = civilDate(payload.date) ?? sampleTime(payload) ?? interval(payload).start;
      break;
    case "daily-respiratory-rate":
      value = num(payload, "breathsPerMinute", "fullSleepSummaryBreathsPerMinute", "rate");
      unit = "breaths/min";
      effectiveDate = civilDate(payload.date) ?? sampleTime(payload) ?? interval(payload).start;
      break;
    case "daily-heart-rate-zones": {
      effectiveDate = civilDate(payload.date);
      const zonesRaw = Array.isArray(payload.heartRateZones)
        ? payload.heartRateZones
        : Array.isArray(payload.zones)
          ? payload.zones
          : undefined;
      if (zonesRaw && zonesRaw.length > 0) {
        const mapped: VitalComponent[] = [];
        for (const zItem of zonesRaw) {
          if (!isObj(zItem)) continue;
          const zLabel =
            typeof zItem.heartRateZoneType === "string"
              ? zItem.heartRateZoneType
              : typeof zItem.zone === "string"
                ? zItem.zone
                : "zone";
          const zVal = num(zItem, "minutes", "value") ?? durationMinutes(zItem.timeInZone ?? zItem.duration);
          if (zVal !== undefined) mapped.push({ label: zLabel, value: zVal, unit: "min" });
        }
        if (mapped.length > 0) {
          components = mapped;
          value = Math.round(mapped.reduce((acc, c) => acc + c.value, 0) * 10) / 10;
          unit = "min";
        }
      }
      break;
    }
    case "sleep": {
      const iv = interval(payload);
      effectiveDate = iv.start;
      effectiveEnd = iv.end;
      const summary = isObj(payload.summary) ? payload.summary : undefined;
      const metaObj = isObj(payload.metadata) ? payload.metadata : undefined;
      const minutesAsleep = summary ? num(summary, "minutesAsleep") : undefined;
      if (minutesAsleep !== undefined) {
        value = Math.round(minutesAsleep);
        unit = "min";
      } else if (iv.start && iv.end) {
        value = Math.round((Date.parse(iv.end) - Date.parse(iv.start)) / 60_000);
        unit = "min";
      }

      const stageMinutes: Record<string, number> = { awake: 0, rem: 0, light: 0, deep: 0 };
      const stagesOut: Array<{ type: string; startTime: string; endTime?: string; minutes: number }> = [];
      let awakeCount = 0;
      let restlessCount = 0;
      let firstRestorativeStartMs: number | undefined;

      if (Array.isArray(payload.stages)) {
        for (const st of payload.stages) {
          if (!isObj(st)) continue;
          const rawType = typeof st.type === "string" ? st.type.toUpperCase() : "";
          const stStart = typeof st.startTime === "string" ? st.startTime : undefined;
          const stEnd = typeof st.endTime === "string" ? st.endTime : undefined;
          if (!rawType || !stStart) continue;
          const startMs = Date.parse(stStart);
          const endMs = stEnd ? Date.parse(stEnd) : Number.NaN;
          const mins =
            !Number.isNaN(endMs) && !Number.isNaN(startMs)
              ? Math.max(0, Math.round((endMs - startMs) / 60_000))
              : 0;
          stagesOut.push({ type: rawType, startTime: stStart, endTime: stEnd, minutes: mins });
          if (rawType === "AWAKE") {
            awakeCount += 1;
            stageMinutes.awake = (stageMinutes.awake ?? 0) + mins;
          } else if (rawType === "REM") {
            stageMinutes.rem = (stageMinutes.rem ?? 0) + mins;
            if (!Number.isNaN(startMs) && (firstRestorativeStartMs === undefined || startMs < firstRestorativeStartMs)) {
              firstRestorativeStartMs = startMs;
            }
          } else if (rawType === "LIGHT" || rawType === "ASLEEP") {
            stageMinutes.light = (stageMinutes.light ?? 0) + mins;
          } else if (rawType === "DEEP") {
            stageMinutes.deep = (stageMinutes.deep ?? 0) + mins;
            if (!Number.isNaN(startMs) && (firstRestorativeStartMs === undefined || startMs < firstRestorativeStartMs)) {
              firstRestorativeStartMs = startMs;
            }
          } else if (rawType === "RESTLESS") {
            restlessCount += 1;
            stageMinutes.restless = (stageMinutes.restless ?? 0) + mins;
          }
        }
      }

      if (summary && Array.isArray(summary.stagesSummary)) {
        for (const ss of summary.stagesSummary) {
          if (!isObj(ss)) continue;
          const rawType = typeof ss.type === "string" ? ss.type.toUpperCase() : "";
          const mins = num(ss, "minutes");
          const cnt = num(ss, "count");
          if (rawType === "AWAKE") {
            if (mins !== undefined && stageMinutes.awake === 0) stageMinutes.awake = Math.round(mins);
            if (cnt !== undefined && awakeCount === 0) awakeCount = Math.round(cnt);
          } else if (rawType === "REM" && mins !== undefined && stageMinutes.rem === 0) {
            stageMinutes.rem = Math.round(mins);
          } else if (rawType === "LIGHT" && mins !== undefined && stageMinutes.light === 0) {
            stageMinutes.light = Math.round(mins);
          } else if (rawType === "DEEP" && mins !== undefined && stageMinutes.deep === 0) {
            stageMinutes.deep = Math.round(mins);
          } else if (rawType === "RESTLESS") {
            if (mins !== undefined && (stageMinutes.restless ?? 0) === 0) stageMinutes.restless = Math.round(mins);
            if (cnt !== undefined && restlessCount === 0) restlessCount = Math.round(cnt);
          }
        }
      }

      // Brief overlapping wake transitions exposed by Google Health API v4 (`sleep.shortAwakenings`).
      const shortAwakeningsOut: Array<{ startTime: string; endTime?: string; minutes: number }> = [];
      let shortAwakeningsMinutes = 0;
      if (Array.isArray(payload.shortAwakenings)) {
        for (const sa of payload.shortAwakenings) {
          if (!isObj(sa)) continue;
          const saStart = typeof sa.startTime === "string" ? sa.startTime : undefined;
          const saEnd = typeof sa.endTime === "string" ? sa.endTime : undefined;
          if (!saStart) continue;
          const startMs = Date.parse(saStart);
          const endMs = saEnd ? Date.parse(saEnd) : Number.NaN;
          const mins =
            !Number.isNaN(endMs) && !Number.isNaN(startMs)
              ? Math.max(0, Math.round(((endMs - startMs) / 60_000) * 10) / 10)
              : 0;
          shortAwakeningsMinutes += mins;
          shortAwakeningsOut.push({ startTime: saStart, endTime: saEnd, minutes: mins });
        }
      }
      shortAwakeningsMinutes = Math.round(shortAwakeningsMinutes * 10) / 10;

      const resolvedMinutesAsleep = minutesAsleep !== undefined ? Math.round(minutesAsleep) : value;
      const summaryInPeriod = summary ? num(summary, "minutesInSleepPeriod", "minutesInBed") : undefined;
      const minutesInBed =
        summaryInPeriod !== undefined
          ? Math.round(summaryInPeriod)
          : iv.start && iv.end && !Number.isNaN(Date.parse(iv.start)) && !Number.isNaN(Date.parse(iv.end))
            ? Math.round((Date.parse(iv.end) - Date.parse(iv.start)) / 60_000)
            : value;
      const minutesAwake = summary ? num(summary, "minutesAwake") ?? stageMinutes.awake : stageMinutes.awake;
      const minutesToFallAsleep = summary ? num(summary, "minutesToFallAsleep") : undefined;
      const minutesAfterWakeUp = summary ? num(summary, "minutesAfterWakeUp") : undefined;

      // Official Google Health API v4 efficiency formula: round((minutesAsleep / minutesInSleepPeriod) * 100).
      const sleepEfficiencyPercent =
        resolvedMinutesAsleep !== undefined && minutesInBed !== undefined && minutesInBed > 0
          ? Math.max(0, Math.min(100, Math.round((resolvedMinutesAsleep / minutesInBed) * 100)))
          : undefined;

      const restorativeMinutes = (stageMinutes.deep ?? 0) + (stageMinutes.rem ?? 0);
      const restorativePercent =
        resolvedMinutesAsleep !== undefined && resolvedMinutesAsleep > 0 && restorativeMinutes > 0
          ? Math.min(100, Math.round((restorativeMinutes / resolvedMinutesAsleep) * 100))
          : undefined;

      const bedtimeMs = iv.start ? Date.parse(iv.start) : Number.NaN;
      const timeToFirstDeepOrRemMinutes =
        !Number.isNaN(bedtimeMs) && firstRestorativeStartMs !== undefined && firstRestorativeStartMs >= bedtimeMs
          ? Math.round((firstRestorativeStartMs - bedtimeMs) / 60_000)
          : undefined;

      const outOfBedCount = Array.isArray(payload.outOfBedSegments) ? payload.outOfBedSegments.length : 0;
      const devName = sourceDevice(dp);
      details = {
        bedtime: iv.start,
        wakeTime: iv.end,
        sourceDevice: devName,
        sleepType: typeof payload.type === "string" ? payload.type : undefined,
        stagesStatus: typeof metaObj?.stagesStatus === "string" ? metaObj.stagesStatus : undefined,
        minutesAsleep: resolvedMinutesAsleep,
        minutesAwake: minutesAwake !== undefined ? Math.round(minutesAwake) : undefined,
        minutesInBed,
        minutesInSleepPeriod: minutesInBed,
        sleepEfficiencyPercent,
        minutesToFallAsleep: minutesToFallAsleep !== undefined ? Math.round(minutesToFallAsleep) : undefined,
        minutesAfterWakeUp: minutesAfterWakeUp !== undefined ? Math.round(minutesAfterWakeUp) : undefined,
        awakeCount,
        fullAwakeningsCount: awakeCount,
        shortAwakeningsCount: shortAwakeningsOut.length,
        shortAwakeningsMinutes,
        restlessCount: restlessCount > 0 ? restlessCount : undefined,
        restorativeMinutes: restorativeMinutes > 0 ? restorativeMinutes : undefined,
        restorativePercent,
        timeToFirstDeepOrRemMinutes,
        outOfBedCount,
        mainSleep: typeof metaObj?.mainSleep === "boolean" ? metaObj.mainSleep : undefined,
        stageMinutes,
        stages: stagesOut.slice(0, 120),
        shortAwakenings: shortAwakeningsOut.length > 0 ? shortAwakeningsOut.slice(0, 60) : undefined,
      };
      break;
    }
    case "steps": {
      const iv = interval(payload);
      value = num(payload, "count");
      unit = "steps";
      effectiveDate = iv.start;
      effectiveEnd = iv.end;
      break;
    }
    case "distance": {
      const iv = interval(payload);
      const millimeters = num(payload, "millimeters");
      const meters = num(payload, "meters") ?? (millimeters !== undefined ? millimeters / 1000 : undefined);
      if (meters !== undefined) {
        const miles = meters / 1609.344;
        value = miles >= 10 ? Math.round(miles * 10) / 10 : Math.round(miles * 100) / 100;
      }
      unit = "miles";
      effectiveDate = iv.start;
      effectiveEnd = iv.end;
      break;
    }
    case "exercise": {
      const iv = interval(payload);
      effectiveDate = iv.start;
      effectiveEnd = iv.end;
      const exerciseType = typeof payload.exerciseType === "string" ? payload.exerciseType : undefined;
      if (exerciseType) label = `Exercise (${exerciseType.toLowerCase().replace(/_/g, " ")})`;
      const activeDur = durationMinutes(payload.activeDuration);
      if (activeDur !== undefined) {
        value = activeDur;
        unit = "min";
      } else if (iv.start && iv.end) {
        value = Math.round((Date.parse(iv.end) - Date.parse(iv.start)) / 60_000);
        unit = "min";
      }
      const ms = isObj(payload.metricsSummary) ? payload.metricsSummary : undefined;
      if (ms || exerciseType) {
        const distMm = ms ? num(ms, "distanceMillimeters") : undefined;
        const distMeters = distMm !== undefined ? distMm / 1000 : ms ? num(ms, "distanceMeters") : undefined;
        const distMiles =
          distMeters !== undefined
            ? distMeters / 1609.344 >= 10
              ? Math.round((distMeters / 1609.344) * 10) / 10
              : Math.round((distMeters / 1609.344) * 100) / 100
            : undefined;
        details = {
          exerciseType: exerciseType ?? "WORKOUT",
          sourceDevice: sourceDevice(dp),
          startTime: iv.start,
          endTime: iv.end,
          activeMinutes: value,
          caloriesKcal: ms ? num(ms, "caloriesKcal", "calories") : undefined,
          steps: ms ? num(ms, "steps") : undefined,
          distanceMiles: distMiles,
          avgHeartRate: ms ? num(ms, "averageHeartRateBeatsPerMinute", "avgHeartRate") : undefined,
          maxHeartRate: ms ? num(ms, "maxHeartRateBeatsPerMinute", "maxHeartRate") : undefined,
          activeZoneMinutes: ms ? num(ms, "activeZoneMinutes") : undefined,
        };
      }
      break;
    }
  }

  if (value === undefined || !effectiveDate) return undefined;
  return {
    id: stableId(dataType, dp, effectiveDate),
    type: meta.type,
    label,
    value,
    unit,
    components,
    details,
    effectiveDate,
    effectiveEnd,
    codes: [],
    attribution: {
      source: "google-health",
      sourceRef: dp.name ?? `users/me/dataTypes/${dataType}`,
      fetchedAt,
    },
  };
}

/**
 * Maps a single `:dailyRollUp` response item into a normalized Vital record.
 * Handles both nested camelCase union payloads (e.g. `totalCalories`) and flat rollup objects.
 */
export function mapRollupDataPoint(
  dataType: RollupOnlyDataType,
  rp: Record<string, unknown>,
  fetchedAt: string,
): Vital | undefined {
  const meta = ROLLUP_META[dataType];
  const nested = rp[dataTypeField(dataType)];
  const payload: Obj = isObj(nested) ? nested : rp;

  const effectiveDate =
    civilDate(rp.date) ??
    civilDate(payload.date) ??
    (typeof rp.startTime === "string" ? rp.startTime : undefined) ??
    (typeof payload.startTime === "string" ? payload.startTime : undefined);
  const effectiveEnd =
    typeof rp.endTime === "string"
      ? rp.endTime
      : typeof payload.endTime === "string"
        ? payload.endTime
        : undefined;

  if (!effectiveDate) return undefined;

  let value: number | undefined;
  let components: VitalComponent[] | undefined;

  switch (dataType) {
    case "floors":
      value = num(payload, "countSum", "floorsSum", "count", "sum", "value");
      break;
    case "total-calories":
      value = num(payload, "kcalSum", "caloriesSum", "kilocalories", "kcal", "calories", "sum", "value");
      break;
    case "active-minutes":
      value =
        num(payload, "activeMinutesSum", "minutesSum", "minutes", "count", "sum", "value") ??
        durationMinutes(payload.activeDurationSum ?? payload.durationSum ?? payload.duration);
      break;
    case "calories-in-heart-rate-zone":
    case "time-in-heart-rate-zone": {
      const zonesRaw = Array.isArray(payload.zones)
        ? payload.zones
        : Array.isArray(payload.heartRateZones)
          ? payload.heartRateZones
          : undefined;
      if (zonesRaw && zonesRaw.length > 0) {
        const mapped: VitalComponent[] = [];
        for (const zItem of zonesRaw) {
          if (!isObj(zItem)) continue;
          const zLabel =
            typeof zItem.zone === "string"
              ? zItem.zone
              : typeof zItem.name === "string"
                ? zItem.name
                : "zone";
          const zVal =
            dataType === "calories-in-heart-rate-zone"
              ? num(zItem, "kcalSum", "kcal", "calories", "value")
              : num(zItem, "minutesSum", "minutes", "value") ?? durationMinutes(zItem.duration ?? zItem.timeInZone);
          if (zVal !== undefined) mapped.push({ label: zLabel, value: zVal, unit: meta.unit });
        }
        if (mapped.length > 0) {
          components = mapped;
          value = Math.round(mapped.reduce((acc, c) => acc + c.value, 0) * 10) / 10;
        }
      }
      if (value === undefined) {
        value =
          dataType === "calories-in-heart-rate-zone"
            ? num(payload, "kcalSum", "kcal", "calories", "sum", "value")
            : num(payload, "minutesSum", "minutes", "sum", "value") ?? durationMinutes(payload.durationSum ?? payload.duration);
      }
      break;
    }
  }

  if (value === undefined) return undefined;
  return {
    id: stableId(`rollup-${dataType}`, rp, effectiveDate),
    type: meta.type,
    label: meta.label,
    value,
    unit: meta.unit,
    components,
    effectiveDate,
    effectiveEnd,
    codes: [],
    attribution: {
      source: "google-health",
      sourceRef: `users/me/dataTypes/${dataType}:dailyRollUp`,
      fetchedAt,
    },
  };
}

/**
 * Maps a physical-time `:rollUp` window for `heart-rate` (e.g. 5-minute buckets across 7 days)
 * into a normalized `heart-rate` vital preserving min/avg/max BPM in `details`.
 */
export function mapHeartRateRollupPoint(rp: Record<string, unknown>, fetchedAt: string): Vital | undefined {
  const startTime = typeof rp.startTime === "string" ? rp.startTime : undefined;
  const endTime = typeof rp.endTime === "string" ? rp.endTime : undefined;
  const payload = isObj(rp.heartRate) ? rp.heartRate : undefined;
  if (!startTime || !payload) return undefined;

  const avg = num(payload, "beatsPerMinuteAvg", "avgBpm", "beatsPerMinute", "avg");
  const min = num(payload, "beatsPerMinuteMin", "minBpm", "min");
  const max = num(payload, "beatsPerMinuteMax", "maxBpm", "max");
  const value = avg ?? max ?? min;
  if (value === undefined) return undefined;

  const details: Record<string, unknown> = { rollupWindow: "5m" };
  if (avg !== undefined) details.avgBpm = Math.round(avg * 10) / 10;
  if (min !== undefined) details.minBpm = Math.round(min * 10) / 10;
  if (max !== undefined) details.maxBpm = Math.round(max * 10) / 10;

  return {
    id: `google:heart-rate-rollup:${startTime}`,
    type: "heart-rate",
    label: "Heart rate",
    value: Math.round(value * 10) / 10,
    unit: "beats/min",
    details,
    effectiveDate: startTime,
    effectiveEnd: endTime,
    codes: [],
    attribution: {
      source: "google-health",
      sourceRef: "users/me/dataTypes/heart-rate:rollUp",
      fetchedAt,
    },
  };
}
