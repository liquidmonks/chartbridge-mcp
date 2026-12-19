/**
 * Google Health API v4 DataPoints -> normalized vitals.
 *
 * Each DataPoint carries one camelCase union field named after its data type
 * (e.g. `heartRate` for `heart-rate`). Field extraction is deliberately defensive:
 * unknown shapes are skipped rather than guessed. Shapes are exercised against synthetic
 * fixtures only; validate against a real account before relying on new data types.
 */
import { createHash } from "node:crypto";
import type { Vital, VitalType } from "../types.js";
import { dataTypeField, type DataPoint } from "./client.js";
import type { VitalListDataType } from "./scopes.js";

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
  return undefined;
}

function interval(o: Obj): { start?: string; end?: string } {
  const iv = o.interval;
  if (!isObj(iv)) return {};
  return {
    start: typeof iv.startTime === "string" ? iv.startTime : undefined,
    end: typeof iv.endTime === "string" ? iv.endTime : undefined,
  };
}

function stableId(dataType: string, dp: DataPoint, when: string): string {
  if (dp.name) return `google:${dp.name}`;
  const h = createHash("sha256").update(`${dataType}|${when}|${JSON.stringify(dp)}`).digest("hex").slice(0, 16);
  return `google:${dataType}:${h}`;
}

const META: Record<VitalListDataType, { type: VitalType; label: string }> = {
  "heart-rate": { type: "heart-rate", label: "Heart rate" },
  "daily-resting-heart-rate": { type: "resting-heart-rate", label: "Resting heart rate" },
  "oxygen-saturation": { type: "spo2", label: "Oxygen saturation" },
  weight: { type: "weight", label: "Body weight" },
  sleep: { type: "sleep", label: "Sleep duration" },
  steps: { type: "steps", label: "Steps" },
};

export function mapDataPoint(dataType: VitalListDataType, dp: DataPoint, fetchedAt: string): Vital | undefined {
  const payload = dp[dataTypeField(dataType)];
  if (!isObj(payload)) return undefined;
  const meta = META[dataType];

  let value: number | undefined;
  let unit: string | undefined;
  let effectiveDate: string | undefined;
  let effectiveEnd: string | undefined;

  switch (dataType) {
    case "heart-rate":
      value = num(payload, "beatsPerMinute", "bpm");
      unit = "beats/min";
      effectiveDate = sampleTime(payload);
      break;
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
      value = grams === undefined ? undefined : Math.round((grams / 1000) * 100) / 100;
      unit = "kg";
      effectiveDate = sampleTime(payload);
      break;
    }
    case "sleep": {
      const iv = interval(payload);
      effectiveDate = iv.start;
      effectiveEnd = iv.end;
      if (iv.start && iv.end) {
        value = Math.round((Date.parse(iv.end) - Date.parse(iv.start)) / 60_000);
        unit = "min";
      }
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
  }

  if (value === undefined || !effectiveDate) return undefined;
  return {
    id: stableId(dataType, dp, effectiveDate),
    type: meta.type,
    label: meta.label,
    value,
    unit,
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
