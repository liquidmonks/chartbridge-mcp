/**
 * Shared US / English-unit normalization and warm, kid-simple "friendly family doctor"
 * natural-language formatters used across Google Health & Epic mappers, SQLite cache reads,
 * MCP voice/chat tools, Marlow, and the web dashboard.
 *
 * Guarantees:
 *  - Zero metric units leak to users or voice assistants (`kg`/`g` -> `lbs`, `m`/`km`/`mm` -> `miles`,
 *    height `cm`/`m`/`in` -> `in` + `"5 feet 10 inches"`, `Cel`/`°C` -> `°F`, `kcal` -> `calories`).
 *  - Every duration, count, sleep stage, workout, and vital reading can be spoken out loud
 *    naturally like a kind doctor talking to a 5-year-old patient—never `"Awake: 72 (13%)"` or `"2x"`.
 */
import type { Vital, VitalComponent, VitalType } from "./adapters/types.js";

const LB_PER_KG = 2.20462262185;
const METERS_PER_MILE = 1609.344;
const CM_PER_INCH = 2.54;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Spell out a duration in minutes as natural spoken English (e.g. `"1 hour and 12 minutes"`). */
export function speakMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "0 minutes";
  const total = Math.max(0, Math.round(minutes));
  if (total === 0) return "less than a minute";
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hPart = h === 1 ? "1 hour" : `${h} hours`;
  const mPart = m === 1 ? "1 minute" : `${m} minutes`;
  if (h === 0) return mPart;
  if (m === 0) return hPart;
  return `${hPart} and ${mPart}`;
}

/** Spell out a count of times naturally (`"once"`, `"twice"`, `"3 times"`). */
export function speakTimes(count: number | null | undefined): string {
  const n = Math.max(0, Math.round(Number(count ?? 0)));
  if (n === 0) return "0 times";
  if (n === 1) return "once";
  if (n === 2) return "twice";
  return `${n} times`;
}

/** Format total inches as natural English feet & inches (`70` -> `"5 feet 10 inches"`). */
export function speakHeightFromInches(totalInches: number): string {
  const rounded = Math.max(0, Math.round(totalInches * 2) / 2);
  const feet = Math.floor(rounded / 12);
  const inches = round1(rounded - feet * 12);
  if (feet <= 0) return `${inches} ${inches === 1 ? "inch" : "inches"}`;
  const ftWord = feet === 1 ? "1 foot" : `${feet} feet`;
  if (inches === 0) return ftWord;
  const inWord = inches === 1 ? "1 inch" : `${inches} inches`;
  return `${ftWord} ${inWord}`;
}

export function compactHeightFromInches(totalInches: number): string {
  const rounded = Math.max(0, Math.round(totalInches * 2) / 2);
  const feet = Math.floor(rounded / 12);
  const inches = round1(rounded - feet * 12);
  if (feet <= 0) return `${inches} in`;
  return inches === 0 ? `${feet} ft` : `${feet} ft ${inches} in`;
}

/**
 * Convert a single numeric measurement + raw unit string (from Epic UCUM or Google Health)
 * into clean US / English customary units (`lbs`, `miles`, `in`, `°F`, `calories`).
 */
export function convertMeasurementToEnglish(
  value: number | undefined,
  rawUnit: string | undefined,
  vitalType?: VitalType,
): { value: number | undefined; unit: string | undefined } {
  if (value === undefined || !Number.isFinite(value)) {
    return { value, unit: normalizeUnitLabel(rawUnit, vitalType) };
  }
  const u = (rawUnit ?? "").trim();
  const lower = u.toLowerCase();

  // Weight -> lbs
  if (
    vitalType === "weight" ||
    lower === "kg" ||
    lower === "kilogram" ||
    lower === "kilograms" ||
    lower === "g" ||
    lower === "gram" ||
    lower === "grams"
  ) {
    if (lower === "g" || lower === "gram" || lower === "grams") {
      return { value: round1((value / 1000) * LB_PER_KG), unit: "lbs" };
    }
    if (lower === "lb" || lower === "lbs" || lower === "[lb_av]" || lower === "pound" || lower === "pounds") {
      return { value: round1(value), unit: "lbs" };
    }
    if (lower === "oz" || lower === "[oz_av]" || lower === "ounce" || lower === "ounces") {
      return { value: round1(value / 16), unit: "lbs" };
    }
    // Default metric kg -> lbs
    if (lower === "kg" || lower === "kilogram" || lower === "kilograms" || vitalType === "weight") {
      return { value: round1(value * LB_PER_KG), unit: "lbs" };
    }
  }
  if (lower === "lb" || lower === "lbs" || lower === "[lb_av]" || lower === "pound" || lower === "pounds") {
    return { value: round1(value), unit: "lbs" };
  }

  // Height -> inches (`in`)
  if (vitalType === "height" || lower === "cm" || lower === "centimeter" || lower === "centimeters" || lower === "[in_i]") {
    if (lower === "cm" || lower === "centimeter" || lower === "centimeters") {
      return { value: round1(value / CM_PER_INCH), unit: "in" };
    }
    if (lower === "m" || lower === "meter" || lower === "meters") {
      return { value: round1((value * 100) / CM_PER_INCH), unit: "in" };
    }
    if (lower === "ft" || lower === "[ft_i]" || lower === "foot" || lower === "feet") {
      return { value: round1(value * 12), unit: "in" };
    }
    return { value: round1(value), unit: "in" };
  }

  // Distance -> miles
  if (
    vitalType === "distance" ||
    lower === "m" ||
    lower === "meter" ||
    lower === "meters" ||
    lower === "km" ||
    lower === "kilometer" ||
    lower === "kilometers" ||
    lower === "mm" ||
    lower === "millimeter" ||
    lower === "millimeters" ||
    lower === "mi" ||
    lower === "mile" ||
    lower === "miles" ||
    lower === "[mi_i]"
  ) {
    if (lower === "mi" || lower === "mile" || lower === "miles" || lower === "[mi_i]") {
      return { value: value >= 10 ? round1(value) : round2(value), unit: "miles" };
    }
    const meters =
      lower === "km" || lower === "kilometer" || lower === "kilometers"
        ? value * 1000
        : lower === "mm" || lower === "millimeter" || lower === "millimeters"
          ? value / 1000
          : value;
    const miles = meters / METERS_PER_MILE;
    return { value: miles >= 10 ? round1(miles) : round2(miles), unit: "miles" };
  }

  // Body temperature -> °F
  if (
    vitalType === "body-temperature" ||
    lower === "cel" ||
    lower === "°c" ||
    lower === "degc" ||
    lower === "celsius" ||
    lower === "°f" ||
    lower === "[degf]" ||
    lower === "degf" ||
    lower === "fahrenheit"
  ) {
    if (lower === "°f" || lower === "[degf]" || lower === "degf" || lower === "fahrenheit" || (lower === "f" && value > 60)) {
      return { value: round1(value), unit: "°F" };
    }
    // Heuristic guard: if unit was omitted on body-temperature and value is already ~95-108, treat as °F
    if (!lower && value >= 80) {
      return { value: round1(value), unit: "°F" };
    }
    return { value: round1((value * 9) / 5 + 32), unit: "°F" };
  }

  if (vitalType === "bmi" || lower === "kg/m2" || lower === "kg/m^2") {
    return { value: round1(value), unit: undefined };
  }

  return { value, unit: normalizeUnitLabel(rawUnit, vitalType) };
}

function normalizeUnitLabel(rawUnit: string | undefined, vitalType?: VitalType): string | undefined {
  if (vitalType === "bmi") return undefined;
  if (!rawUnit) return rawUnit;
  const lower = rawUnit.trim().toLowerCase();
  if (lower === "kg/m2" || lower === "kg/m^2") return undefined;
  if (lower === "kcal" || lower === "cal" || lower === "kilocalories") return "calories";
  if (lower === "beats/minute") return "beats/min";
  if (lower === "breaths/minute") return "breaths/min";
  if (lower === "mm[hg]") return "mmHg";
  if (lower === "kg" && vitalType === "weight") return "lbs";
  return rawUnit.trim();
}

function convertComponentToEnglish(comp: VitalComponent): VitalComponent {
  const lowerLabel = comp.label.toLowerCase();
  const guessedType: VitalType | undefined = lowerLabel.includes("weight")
    ? "weight"
    : lowerLabel.includes("height")
      ? "height"
      : lowerLabel.includes("temp")
        ? "body-temperature"
        : undefined;
  const converted = convertMeasurementToEnglish(comp.value, comp.unit, guessedType);
  return {
    ...comp,
    value: converted.value ?? comp.value,
    unit: converted.unit,
  };
}

/**
 * Normalize an entire Vital record (including components and exercise `details.distanceMeters`)
 * into US / English customary units. Idempotent: safe to call both in mappers and on SQLite reads.
 */
export function normalizeVitalToEnglishUnits(vital: Vital): Vital {
  const converted = convertMeasurementToEnglish(vital.value, vital.unit, vital.type);
  let details = vital.details;
  if (details && typeof details === "object") {
    const det = { ...details };
    if (typeof det.distanceMeters === "number" && Number.isFinite(det.distanceMeters) && det.distanceMiles === undefined) {
      const mi = det.distanceMeters / METERS_PER_MILE;
      det.distanceMiles = mi >= 10 ? round1(mi) : round2(mi);
    }
    delete det.distanceMeters;
    details = det;
  }
  return {
    ...vital,
    value: converted.value,
    unit: converted.unit,
    components: vital.components ? vital.components.map(convertComponentToEnglish) : undefined,
    details,
  };
}

/**
 * Build a warm, natural-language spoken explanation for a single Vital reading or session
 * (written like a kind family doctor explaining the numbers simply to a 5-year-old).
 */
export function describeVitalInPlainEnglish(vital: Vital): string {
  const v = normalizeVitalToEnglishUnits(vital);
  if (v.type === "sleep") {
    const det = (v.details ?? {}) as Record<string, unknown>;
    const st = (det.stageMinutes ?? {}) as Record<string, number>;
    const asleep = typeof det.minutesAsleep === "number" ? det.minutesAsleep : (v.value ?? 0);
    const inBed = typeof det.minutesInBed === "number" ? det.minutesInBed : null;
    const eff =
      typeof det.sleepEfficiencyPercent === "number"
        ? det.sleepEfficiencyPercent
        : inBed && inBed > 0
          ? Math.round((asleep / inBed) * 100)
          : null;
    const deep = typeof st.deep === "number" ? st.deep : typeof st.DEEP === "number" ? st.DEEP : 0;
    const rem = typeof st.rem === "number" ? st.rem : typeof st.REM === "number" ? st.REM : 0;
    const light = typeof st.light === "number" ? st.light : typeof st.LIGHT === "number" ? st.LIGHT : 0;
    const awakeMin =
      typeof det.minutesAwake === "number"
        ? det.minutesAwake
        : typeof st.awake === "number"
          ? st.awake
          : typeof st.AWAKE === "number"
            ? st.AWAKE
            : 0;
    const fullAwake =
      typeof det.fullAwakeningsCount === "number"
        ? det.fullAwakeningsCount
        : typeof det.awakeCount === "number"
          ? det.awakeCount
          : 0;
    const shortAwake = typeof det.shortAwakeningsCount === "number" ? det.shortAwakeningsCount : 0;

    const sentences: string[] = [];
    if (inBed) {
      sentences.push(
        `You were in bed for ${speakMinutes(inBed)} and slept for ${speakMinutes(asleep)}${eff !== null ? `, spending ${eff}% of your bed time fast asleep` : ""}.`,
      );
    } else {
      sentences.push(`You slept for ${speakMinutes(asleep)}.`);
    }
    if (deep > 0 || rem > 0 || light > 0) {
      sentences.push(
        `Your body got ${speakMinutes(deep)} of deep recharging sleep, ${speakMinutes(rem)} of dreaming sleep, and ${speakMinutes(light)} of gentle light sleep.`,
      );
    }
    if (awakeMin > 0 || fullAwake > 0) {
      const wakeDetail =
        fullAwake === 0
          ? `You stayed mostly asleep with about ${speakMinutes(awakeMin)} of brief wakeful moments.`
          : `You were awake for ${speakMinutes(awakeMin)} in total and woke up all the way ${speakTimes(fullAwake)}${shortAwake > 0 ? `, with ${shortAwake} tiny toss-and-turn moments` : ""}.`;
      sentences.push(wakeDetail);
    }
    return sentences.join(" ");
  }

  if (v.type === "exercise") {
    const det = (v.details ?? {}) as Record<string, unknown>;
    const cleanName = v.label.replace(/^Exercise\s*\((.+)\)$/i, "$1");
    const bits: string[] = [`You did ${cleanName} for ${speakMinutes(v.value ?? 0)}`];
    if (typeof det.distanceMiles === "number" && det.distanceMiles > 0) {
      bits.push(`going ${det.distanceMiles} ${det.distanceMiles === 1 ? "mile" : "miles"}`);
    }
    if (typeof det.caloriesKcal === "number" && det.caloriesKcal > 0) {
      bits.push(`burning about ${Math.round(det.caloriesKcal)} calories`);
    }
    let out = `${bits.join(", ")}.`;
    const avgHr = typeof det.avgHeartRate === "number" ? det.avgHeartRate : typeof det.averageHeartRateBpm === "number" ? det.averageHeartRateBpm : undefined;
    const maxHr = typeof det.maxHeartRate === "number" ? det.maxHeartRate : typeof det.maxHeartRateBpm === "number" ? det.maxHeartRateBpm : undefined;
    if (avgHr !== undefined) {
      out += ` Your heart beat around ${Math.round(avgHr)} beats per minute on average${maxHr !== undefined ? ` and reached ${Math.round(maxHr)} beats per minute at your fastest` : ""}.`;
    }
    return out;
  }

  if (v.type === "blood-pressure" && v.components && v.components.length >= 2) {
    const sys = v.components.find((c) => /systolic/i.test(c.label)) ?? v.components[0]!;
    const dia = v.components.find((c) => /diastolic/i.test(c.label)) ?? v.components[1]!;
    return `Blood pressure was ${Math.round(sys.value)} over ${Math.round(dia.value)} (${Math.round(sys.value)} when your heart squeezes and ${Math.round(dia.value)} while it rests between beats).`;
  }

  if (v.value === undefined) return v.label;

  switch (v.type) {
    case "heart-rate":
      return `Your heart was beating ${Math.round(v.value)} times a minute.`;
    case "resting-heart-rate":
      return `While resting quietly, your heart beat ${Math.round(v.value)} times a minute.`;
    case "spo2":
      return `Your blood oxygen was ${round1(v.value)}%, meaning your lungs are carrying plenty of fresh air through your body.`;
    case "weight":
      return `Body weight was ${round1(v.value)} pounds.`;
    case "height":
      return `Height was ${speakHeightFromInches(v.value)}.`;
    case "body-temperature":
      return `Body temperature was ${round1(v.value)} degrees Fahrenheit.`;
    case "distance":
      return `You traveled ${v.value} ${v.value === 1 ? "mile" : "miles"}.`;
    case "steps":
      return `You took ${Math.round(v.value).toLocaleString("en-US")} steps.`;
    case "active-minutes":
      return `You moved actively for ${speakMinutes(v.value)}.`;
    case "calories":
      return `Your body used about ${Math.round(v.value).toLocaleString("en-US")} calories of energy.`;
    case "floors":
      return `You climbed ${Math.round(v.value)} ${Math.round(v.value) === 1 ? "flight" : "flights"} of stairs.`;
    case "respiratory-rate":
      return `You took about ${round1(v.value)} breaths a minute while resting.`;
    default:
      return `${v.label}: ${round1(v.value)}${v.unit ? ` ${v.unit}` : ""}.`;
  }
}
