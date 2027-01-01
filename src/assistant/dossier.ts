/**
 * Deterministic per-profile longitudinal dossier for Marlow (the ChartBridge health guide).
 *
 * Precomputes medical history (medications, conditions, allergies, immunizations, clinical vitals,
 * visit notes), sleep patterns (7/30/90d duration, efficiency %, Deep/REM restorative share,
 * latency, bedtime/wake consistency, weekday vs weekend rhythm), exercise & cardio patterns
 * (workouts, daily steps, active minutes vs 150m/wk target, resting HR baseline & shifts), and
 * sample-counted cross-domain timing associations — with zero LLM guesswork.
 */
import type { Medication, NormalizedRecords, Vital } from "../adapters/types.js";
import { formatDateYmd } from "../calendar/brief.js";
import type { ToolContext } from "../mcp/tools.js";
import { DEFAULT_PROFILE_ID, mergeProfiles, normalizeProfileId, type ProfileDefinition } from "../profiles.js";
import { normalizeVitalToEnglishUnits, speakHeightFromInches } from "../units-and-prose.js";

export interface QuickPromptChip {
  label: string;
  prompt: string;
}

export interface WindowSleepStats {
  windowDays: number;
  nightsCount: number;
  meanMinutes: number | null;
  medianMinutes: number | null;
  meanEfficiencyPct: number | null;
  meanDeepMinutes: number | null;
  meanRemMinutes: number | null;
  meanRestorativePct: number | null;
  meanLatencyMinutes: number | null;
  meanAwakenings: number | null;
  shortestNight: { date: string; minutes: number } | null;
  longestNight: { date: string; minutes: number } | null;
  avgDebtVs7h30Minutes: number | null;
}

export interface ProfileDossier {
  profileId: string;
  displayName: string;
  generatedAt: string;
  timeZone: string;
  sources: {
    hasEpic: boolean;
    hasGoogleHealth: boolean;
    epicLastSyncAt: string | null;
    googleLastSyncAt: string | null;
  };
  clinical: {
    patientName: string | null;
    birthDate: string | null;
    gender: string | null;
    allergies: Array<{ substance: string; criticality?: string; status?: string; reactions: string[]; recordedDate?: string }>;
    medicationsCounts: { total: number; active: number; completed: number; stopped: number; other: number };
    activeMedications: Array<{ name: string; dose?: string; frequency?: string; route?: string; prescriber?: string; authoredOn?: string }>;
    recentMedicationChanges: Array<{ name: string; status: string; dose?: string; authoredOn?: string }>;
    conditionsCounts: { total: number; active: number };
    activeConditions: Array<{ display: string; onsetDate?: string; recordedDate?: string }>;
    notablePastConditions: Array<{ display: string; status?: string; date?: string }>;
    immunizationsCounts: { total: number };
    recentImmunizations: Array<{ vaccine: string; date?: string; status: string }>;
    clinicalVitalsSummary: Array<{ label: string; latest: string; latestDate: string; count12m: number; range12m?: string }>;
    visitsCounts: { total: number; withBodyText: number; metadataOnly: number };
    recentVisits: Array<{ id: string; date?: string; title: string; type?: string; authors: string[]; excerpt?: string }>;
  };
  sleep: {
    available: boolean;
    windows: { d7: WindowSleepStats; d30: WindowSleepStats; d90: WindowSleepStats };
    typicalBedtimeLocal: string | null;
    typicalWakeLocal: string | null;
    weekdayMeanMinutes30d: number | null;
    weekendMeanMinutes30d: number | null;
    recentNights: Array<{
      date: string;
      minutesAsleep: number;
      efficiencyPct?: number;
      deepMinutes?: number;
      remMinutes?: number;
      latencyMinutes?: number;
      awakenings?: number;
    }>;
  };
  exerciseAndCardio: {
    available: boolean;
    steps: {
      avgDaily7d: number | null;
      daysRecorded7d: number;
      avgDaily30d: number | null;
      daysRecorded30d: number;
      avgDaily90d: number | null;
      bestDay30d: { date: string; steps: number } | null;
    };
    activeMinutes: {
      total7d: number | null;
      weeklyAvg30d: number | null;
      vs150TargetPct: number | null;
    };
    workouts: {
      count7d: number;
      minutes7d: number;
      count30d: number;
      minutes30d: number;
      count90d: number;
      byActivity30d: Record<string, { count: number; minutes: number }>;
      recentSessions: Array<{ date: string; activity: string; minutes: number; calories?: number; avgHr?: number; maxHr?: number }>;
    };
    cardio: {
      latestHeartRate: { bpm: number; at: string; device?: string } | null;
      restingHr7d: number | null;
      restingHr30d: number | null;
      restingHr90d: number | null;
      restingHrDelta7dVs90d: number | null;
      latestSpo2Pct: { value: number; date: string } | null;
      latestWeight: { value: number; unit: string; date: string } | null;
    };
  };
  crossDomainPatterns: string[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function mean(nums: readonly number[]): number | null {
  if (nums.length === 0) return null;
  return round1(nums.reduce((a, b) => a + b, 0) / nums.length);
}

function median(nums: readonly number[]): number | null {
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? round1(s[mid]!) : round1((s[mid - 1]! + s[mid]!) / 2);
}

function localMinutesOfDay(iso: string, timeZone: string): number | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(ms));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "NaN");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "NaN");
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return (h % 24) * 60 + m;
}

function isWeekendYmd(ymd: string): boolean {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return false;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6;
}

/** Circular mean of clock minutes (0..1439) so bedtimes straddling midnight average accurately. */
function circularClockTime(minutesList: readonly number[]): string | null {
  if (minutesList.length === 0) return null;
  let sinSum = 0;
  let cosSum = 0;
  for (const mins of minutesList) {
    const rad = (mins / 1440) * 2 * Math.PI;
    sinSum += Math.sin(rad);
    cosSum += Math.cos(rad);
  }
  let angle = Math.atan2(sinSum / minutesList.length, cosSum / minutesList.length);
  if (angle < 0) angle += 2 * Math.PI;
  const totalMins = Math.round((angle / (2 * Math.PI)) * 1440) % 1440;
  const hh24 = Math.floor(totalMins / 60);
  const mm = String(totalMins % 60).padStart(2, "0");
  const suffix = hh24 >= 12 ? "PM" : "AM";
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return `${hh12}:${mm} ${suffix}`;
}

export function listAllProfiles(ctx: ToolContext): ProfileDefinition[] {
  const discovered = ctx.reader.listProfiles?.() ?? [];
  const allowedSet = ctx.allowedProfiles ? new Set(ctx.allowedProfiles) : undefined;
  const merged = mergeProfiles(ctx.profiles ?? [], discovered);
  const base = allowedSet ? merged.filter((p) => allowedSet.has(p.id)) : merged;
  return base.map((p) => {
    if (p.isDefault && (p.label === "Primary" || p.label === "default")) {
      const patientName = ctx.reader.getAll(p.id).patient?.name;
      const first = patientName?.trim().split(/\s+/)[0];
      if (first && first.length >= 2 && !/synthetic|fixture/i.test(patientName ?? "")) {
        return { ...p, label: first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() };
      }
    }
    return p;
  });
}

export function resolveAllowedProfile(ctx: ToolContext, raw?: string | null): ProfileDefinition {
  const profiles = listAllProfiles(ctx);
  if (!raw || raw.trim() === "") {
    return profiles[0] ?? { id: DEFAULT_PROFILE_ID, label: "Primary", isDefault: true };
  }
  const needle = raw.trim().toLowerCase();
  const byLabel = profiles.find((p) => {
    const lbl = p.label.toLowerCase();
    const stripped = lbl.replace(/\s*\([^)]*\)\s*/g, "").trim();
    return lbl === needle || stripped === needle;
  });
  if (byLabel) return byLabel;
  if (needle === "primary" || needle === "me" || needle === "my") {
    const def = profiles.find((p) => p.isDefault) ?? profiles[0];
    if (def) return def;
  }
  const norm = normalizeProfileId(needle);
  const byId = profiles.find((p) => p.id === norm);
  if (!byId) {
    const valid = profiles.map((p) => `${p.label} (${p.id})`).join(", ");
    throw new Error(`Profile "${raw}" is not available to this account. Permitted profiles: ${valid}`);
  }
  return byId;
}

function computeSleepWindow(nights: Array<{ date: string; v: Vital }>, windowDays: number): WindowSleepStats {
  const durations = nights.map((n) => n.v.value ?? 0).filter((x) => x > 0);
  if (durations.length === 0) {
    return {
      windowDays,
      nightsCount: 0,
      meanMinutes: null,
      medianMinutes: null,
      meanEfficiencyPct: null,
      meanDeepMinutes: null,
      meanRemMinutes: null,
      meanRestorativePct: null,
      meanLatencyMinutes: null,
      meanAwakenings: null,
      shortestNight: null,
      longestNight: null,
      avgDebtVs7h30Minutes: null,
    };
  }
  const effs: number[] = [];
  const deeps: number[] = [];
  const rems: number[] = [];
  const restoratives: number[] = [];
  const latencies: number[] = [];
  const wakes: number[] = [];
  let shortest: { date: string; minutes: number } | null = null;
  let longest: { date: string; minutes: number } | null = null;

  for (const { date, v } of nights) {
    const mins = Math.round(v.value ?? 0);
    if (mins <= 0) continue;
    if (!shortest || mins < shortest.minutes) shortest = { date, minutes: mins };
    if (!longest || mins > longest.minutes) longest = { date, minutes: mins };
    const det = (v.details ?? {}) as Record<string, unknown>;
    if (typeof det.sleepEfficiencyPercent === "number") effs.push(det.sleepEfficiencyPercent);
    const stages = (det.stageMinutes ?? {}) as Record<string, number>;
    const deep = typeof stages.DEEP === "number" ? stages.DEEP : typeof stages.deep === "number" ? stages.deep : undefined;
    const rem = typeof stages.REM === "number" ? stages.REM : typeof stages.rem === "number" ? stages.rem : undefined;
    if (deep !== undefined) deeps.push(deep);
    if (rem !== undefined) rems.push(rem);
    if (typeof det.restorativeSleepPercent === "number") {
      restoratives.push(det.restorativeSleepPercent);
    } else if (deep !== undefined || rem !== undefined) {
      restoratives.push(Math.round((((deep ?? 0) + (rem ?? 0)) / mins) * 100));
    }
    if (typeof det.minutesToFallAsleep === "number") latencies.push(det.minutesToFallAsleep);
    if (typeof det.fullAwakeningsCount === "number") wakes.push(det.fullAwakeningsCount);
  }

  const avg = mean(durations);
  return {
    windowDays,
    nightsCount: durations.length,
    meanMinutes: avg !== null ? Math.round(avg) : null,
    medianMinutes: median(durations),
    meanEfficiencyPct: mean(effs),
    meanDeepMinutes: mean(deeps),
    meanRemMinutes: mean(rems),
    meanRestorativePct: mean(restoratives),
    meanLatencyMinutes: mean(latencies),
    meanAwakenings: mean(wakes),
    shortestNight: shortest,
    longestNight: longest,
    avgDebtVs7h30Minutes: avg !== null ? Math.round(450 - avg) : null,
  };
}

function summarizeClinicalVitals(records: NormalizedRecords, nowMs: number) {
  const cutoff12m = nowMs - 365 * 86_400_000;
  const epicVitals = records.vitals
    .filter((v) => v.attribution.source === "epic-fhir" && v.effectiveDate)
    .map((v) => normalizeVitalToEnglishUnits(v))
    .sort((a, b) => Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate));

  const byType = new Map<string, Vital[]>();
  for (const v of epicVitals) {
    const key = v.type === "other" ? v.label : v.type;
    const arr = byType.get(key) ?? [];
    arr.push(v);
    byType.set(key, arr);
  }

  const out: ProfileDossier["clinical"]["clinicalVitalsSummary"] = [];
  for (const [, list] of byType) {
    const latest = list[0]!;
    const fmtVital = (v: Vital): string => {
      if (v.type === "blood-pressure" && v.components?.length) {
        const sys = v.components.find((c) => /systolic/i.test(c.label))?.value;
        const dia = v.components.find((c) => /diastolic/i.test(c.label))?.value;
        if (sys !== undefined && dia !== undefined) return `${Math.round(sys)} over ${Math.round(dia)}`;
      }
      if (v.value !== undefined) {
        if (v.type === "height") return speakHeightFromInches(v.value);
        if (v.type === "weight") return `${round1(v.value)} pounds`;
        if (v.type === "body-temperature") return `${round1(v.value)} °F`;
        if (v.type === "heart-rate") return `${Math.round(v.value)} beats per minute`;
        if (v.type === "respiratory-rate") return `${round1(v.value)} breaths per minute`;
        return `${round1(v.value)}${v.unit ? ` ${v.unit}` : ""}`;
      }
      return "recorded";
    };
    const in12m = list.filter((v) => Date.parse(v.effectiveDate) >= cutoff12m);
    const scalarVals = in12m.map((v) => v.value).filter((x): x is number => typeof x === "number");
    let range12m: string | undefined;
    if (scalarVals.length >= 2) {
      const lo = round1(Math.min(...scalarVals));
      const hi = round1(Math.max(...scalarVals));
      if (latest.type === "height") {
        range12m = `${speakHeightFromInches(lo)} to ${speakHeightFromInches(hi)}`;
      } else if (latest.type === "weight") {
        range12m = `${lo} to ${hi} pounds`;
      } else {
        range12m = `${lo} to ${hi}${latest.unit ? ` ${latest.unit}` : ""}`;
      }
    }
    out.push({
      label: latest.label,
      latest: fmtVital(latest),
      latestDate: latest.effectiveDate.slice(0, 10),
      count12m: in12m.length,
      range12m,
    });
  }
  return out.slice(0, 10);
}

export function buildProfileDossier(
  ctx: ToolContext,
  profileInput?: string | null,
  opts: { timeZone?: string } = {},
): ProfileDossier {
  const prof = resolveAllowedProfile(ctx, profileInput);
  const timeZone = opts.timeZone ?? "America/Chicago";
  const now = ctx.now?.() ?? new Date();
  const nowMs = now.getTime();
  const records = ctx.reader.getAll(prof.id);
  const states = ctx.reader.syncStates(prof.id);
  const epicState = states.find((s) => s.source === "epic-fhir");
  const googleState = states.find((s) => s.source === "google-health");

  const hasEpic = Boolean(
    epicState ||
      records.patient ||
      records.medications.length > 0 ||
      records.conditions.length > 0 ||
      records.notes.length > 0 ||
      records.allergies.length > 0 ||
      records.immunizations.length > 0,
  );
  const googleVitals = records.vitals.filter((v) => v.attribution.source === "google-health");
  const hasGoogleHealth = Boolean(googleState || googleVitals.length > 0);

  // --- Medications ---
  const sortedMeds = [...records.medications].sort((a, b) => (b.authoredOn ?? "").localeCompare(a.authoredOn ?? ""));
  const isMedStatus = (m: Medication, s: string) => m.status.toLowerCase() === s;
  const activeMeds = sortedMeds.filter((m) => isMedStatus(m, "active"));
  const completedMeds = sortedMeds.filter((m) => isMedStatus(m, "completed"));
  const stoppedMeds = sortedMeds.filter((m) => isMedStatus(m, "stopped"));
  const cutoff180d = nowMs - 180 * 86_400_000;
  const recentMedChanges = sortedMeds
    .filter((m) => m.authoredOn && Date.parse(m.authoredOn) >= cutoff180d)
    .slice(0, 15)
    .map((m) => ({ name: m.name, status: m.status, dose: m.dose, authoredOn: m.authoredOn?.slice(0, 10) }));

  // --- Conditions ---
  const sortedConds = [...records.conditions].sort((a, b) =>
    (b.onsetDate ?? b.recordedDate ?? "").localeCompare(a.onsetDate ?? a.recordedDate ?? ""),
  );
  const activeConds = sortedConds.filter((c) => !c.clinicalStatus || c.clinicalStatus.toLowerCase() === "active");
  const pastConds = sortedConds.filter((c) => c.clinicalStatus && c.clinicalStatus.toLowerCase() !== "active");

  // --- Visits ---
  const sortedNotes = [...records.notes].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const withBodyCount = sortedNotes.filter((n) => Boolean(n.text && n.text.trim().length > 0)).length;

  // --- Sleep (bucketed by wake date in user's timezone) ---
  const sleepRows = googleVitals
    .filter((v) => v.type === "sleep" && (v.value ?? 0) > 0 && v.effectiveDate)
    .sort((a, b) => Date.parse(b.effectiveEnd ?? b.effectiveDate) - Date.parse(a.effectiveEnd ?? a.effectiveDate));

  // Keep longest main sleep session per wake date for clean nightly stats.
  const nightByDate = new Map<string, Vital>();
  for (const s of sleepRows) {
    const wakeIso = s.effectiveEnd ?? s.effectiveDate;
    const ymd = formatDateYmd(new Date(wakeIso), timeZone);
    const prev = nightByDate.get(ymd);
    if (!prev || (s.value ?? 0) > (prev.value ?? 0)) nightByDate.set(ymd, s);
  }
  const allNights = [...nightByDate.entries()]
    .map(([date, v]) => ({ date, v, ms: Date.parse(v.effectiveEnd ?? v.effectiveDate) }))
    .sort((a, b) => b.ms - a.ms);

  const inDays = <T extends { ms: number }>(arr: T[], days: number) => arr.filter((x) => x.ms >= nowMs - days * 86_400_000);
  const nights7 = inDays(allNights, 7);
  const nights30 = inDays(allNights, 30);
  const nights90 = inDays(allNights, 90);

  const bedtimes30: number[] = [];
  const waketimes30: number[] = [];
  const weekdayDurs30: number[] = [];
  const weekendDurs30: number[] = [];
  for (const n of nights30) {
    const bed = localMinutesOfDay(n.v.effectiveDate, timeZone);
    const wake = n.v.effectiveEnd ? localMinutesOfDay(n.v.effectiveEnd, timeZone) : null;
    if (bed !== null) bedtimes30.push(bed);
    if (wake !== null) waketimes30.push(wake);
    if (isWeekendYmd(n.date)) weekendDurs30.push(n.v.value ?? 0);
    else weekdayDurs30.push(n.v.value ?? 0);
  }

  // --- Exercise, Steps, Active Minutes & Cardio ---
  const dailySumMap = (type: string, days: number): Map<string, number> => {
    const cutoff = nowMs - days * 86_400_000;
    const m = new Map<string, number>();
    for (const v of googleVitals) {
      if (v.type !== type || v.value === undefined) continue;
      const ms = Date.parse(v.effectiveDate);
      if (ms < cutoff) continue;
      const ymd = formatDateYmd(new Date(ms), timeZone);
      m.set(ymd, (m.get(ymd) ?? 0) + v.value);
    }
    return m;
  };

  const stepsMap7 = dailySumMap("steps", 7);
  const stepsMap30 = dailySumMap("steps", 30);
  const stepsMap90 = dailySumMap("steps", 90);
  const nonZeroSteps = (m: Map<string, number>) => [...m.values()].filter((x) => x > 0);
  let bestStepDay30: { date: string; steps: number } | null = null;
  for (const [date, steps] of stepsMap30) {
    const rounded = Math.round(steps);
    if (rounded > 0 && (!bestStepDay30 || rounded > bestStepDay30.steps)) {
      bestStepDay30 = { date, steps: rounded };
    }
  }

  const activeMap7 = dailySumMap("active-minutes", 7);
  const activeMap30 = dailySumMap("active-minutes", 30);
  const totalActive7 = activeMap7.size > 0 ? Math.round([...activeMap7.values()].reduce((a, b) => a + b, 0)) : null;
  const totalActive30 = activeMap30.size > 0 ? [...activeMap30.values()].reduce((a, b) => a + b, 0) : null;
  const weeklyAvgActive30 = totalActive30 !== null ? Math.round((totalActive30 / 30) * 7) : null;

  const workoutsAll = googleVitals
    .filter((v) => v.type === "exercise" && v.effectiveDate)
    .map((v) => ({ v, ms: Date.parse(v.effectiveDate), date: formatDateYmd(new Date(v.effectiveDate), timeZone) }))
    .sort((a, b) => b.ms - a.ms);
  const workouts7 = inDays(workoutsAll, 7);
  const workouts30 = inDays(workoutsAll, 30);
  const workouts90 = inDays(workoutsAll, 90);
  const byActivity30d: Record<string, { count: number; minutes: number }> = {};
  for (const w of workouts30) {
    const act = w.v.label || "Workout";
    const cur = byActivity30d[act] ?? { count: 0, minutes: 0 };
    cur.count += 1;
    cur.minutes += Math.round(w.v.value ?? 0);
    byActivity30d[act] = cur;
  }

  // Resting HR & Live HR
  const rhrRows = googleVitals
    .filter((v) => v.type === "resting-heart-rate" && typeof v.value === "number")
    .map((v) => ({ v, ms: Date.parse(v.effectiveDate), date: formatDateYmd(new Date(v.effectiveDate), timeZone) }))
    .sort((a, b) => b.ms - a.ms);
  const rhr7 = mean(inDays(rhrRows, 7).map((r) => r.v.value!));
  const rhr30 = mean(inDays(rhrRows, 30).map((r) => r.v.value!));
  const rhr90 = mean(inDays(rhrRows, 90).map((r) => r.v.value!));

  const hrRows = googleVitals
    .filter((v) => v.type === "heart-rate" && typeof v.value === "number")
    .sort((a, b) => Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate));
  const latestHr = hrRows[0];
  const latestHrDevice = typeof latestHr?.details?.sourceDevice === "string" ? latestHr.details.sourceDevice : undefined;

  const spo2Rows = googleVitals
    .filter((v) => v.type === "spo2" && typeof v.value === "number")
    .sort((a, b) => Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate));
  const weightRows = [...googleVitals, ...records.vitals.filter((v) => v.attribution.source === "epic-fhir")]
    .filter((v) => v.type === "weight" && typeof v.value === "number")
    .map((v) => normalizeVitalToEnglishUnits(v))
    .sort((a, b) => Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate));

  // --- Cross-Domain Timing Associations (sample-counted, strictly non-causal) ---
  const patterns: string[] = [];
  const rhrByDate = new Map<string, number>();
  for (const r of inDays(rhrRows, 90)) {
    if (!rhrByDate.has(r.date)) rhrByDate.set(r.date, r.v.value!);
  }
  const shortSleepRhr: number[] = [];
  const fullSleepRhr: number[] = [];
  for (const n of nights90) {
    const rhr = rhrByDate.get(n.date);
    if (rhr === undefined) continue;
    if ((n.v.value ?? 0) < 390) shortSleepRhr.push(rhr);
    else if ((n.v.value ?? 0) >= 420) fullSleepRhr.push(rhr);
  }
  if (shortSleepRhr.length >= 3 && fullSleepRhr.length >= 3) {
    const shortAvg = mean(shortSleepRhr)!;
    const fullAvg = mean(fullSleepRhr)!;
    const diff = round1(shortAvg - fullAvg);
    const dirWord =
      Math.abs(diff) < 0.5
        ? "stayed right around the same pace"
        : diff > 0
          ? `beat about ${Math.abs(diff)} beats per minute faster`
          : `beat about ${Math.abs(diff)} beats per minute slower`;
    patterns.push(
      `After shorter nights of sleep (under 6 and a half hours, ${shortSleepRhr.length} nights), your resting heart ${dirWord} the next day (${shortAvg} beats per minute) compared with nights when you slept 7 hours or more (${fullAvg} beats per minute across ${fullSleepRhr.length} nights). This is simply a pattern we noticed side by side, not proof that one caused the other.`,
    );
  }

  const workoutDates90 = new Set(workouts90.map((w) => w.date));
  for (const [d, st] of stepsMap90) {
    if (st >= 9000) workoutDates90.add(d);
  }
  const activeDaySleepEff: number[] = [];
  const restDaySleepEff: number[] = [];
  for (const n of nights90) {
    const eff = typeof n.v.details?.sleepEfficiencyPercent === "number" ? n.v.details.sleepEfficiencyPercent : undefined;
    if (eff === undefined) continue;
    // Compare prior day's movement/workout to that night's sleep wake-date
    const prevDay = formatDateYmd(new Date(n.ms - 16 * 3_600_000), timeZone);
    if (workoutDates90.has(prevDay)) activeDaySleepEff.push(eff);
    else restDaySleepEff.push(eff);
  }
  if (activeDaySleepEff.length >= 3 && restDaySleepEff.length >= 3) {
    patterns.push(
      `On nights after big movement days (a workout or 9,000+ steps, ${activeDaySleepEff.length} nights), you spent about ${mean(activeDaySleepEff)}% of your bed time asleep, compared with ${mean(restDaySleepEff)}% after quieter days (${restDaySleepEff.length} nights).`,
    );
  }

  if (recentMedChanges.length > 0 && hasGoogleHealth) {
    const names = recentMedChanges.slice(0, 3).map((m) => `${m.name} (${m.status}, ${m.authoredOn})`).join("; ");
    patterns.push(`Recent medicine updates on your calendar over the last 6 months (helpful for matching dates, not for guessing side effects): ${names}.`);
  }

  return {
    profileId: prof.id,
    displayName: prof.label,
    generatedAt: now.toISOString(),
    timeZone,
    sources: {
      hasEpic,
      hasGoogleHealth,
      epicLastSyncAt: epicState?.lastSyncAt ?? null,
      googleLastSyncAt: googleState?.lastSyncAt ?? null,
    },
    clinical: {
      patientName: records.patient?.name ?? null,
      birthDate: records.patient?.birthDate ?? null,
      gender: records.patient?.gender ?? null,
      allergies: records.allergies.map((a) => ({
        substance: a.substance,
        criticality: a.criticality,
        status: a.clinicalStatus,
        reactions: a.reactions,
        recordedDate: a.recordedDate?.slice(0, 10),
      })),
      medicationsCounts: {
        total: sortedMeds.length,
        active: activeMeds.length,
        completed: completedMeds.length,
        stopped: stoppedMeds.length,
        other: Math.max(0, sortedMeds.length - activeMeds.length - completedMeds.length - stoppedMeds.length),
      },
      activeMedications: activeMeds.slice(0, 30).map((m) => ({
        name: m.name,
        dose: m.dose,
        frequency: m.frequency,
        route: m.route,
        prescriber: m.prescriber,
        authoredOn: m.authoredOn?.slice(0, 10),
      })),
      recentMedicationChanges: recentMedChanges,
      conditionsCounts: { total: sortedConds.length, active: activeConds.length },
      activeConditions: activeConds.slice(0, 30).map((c) => ({
        display: c.display,
        onsetDate: c.onsetDate?.slice(0, 10),
        recordedDate: c.recordedDate?.slice(0, 10),
      })),
      notablePastConditions: pastConds.slice(0, 15).map((c) => ({
        display: c.display,
        status: c.clinicalStatus,
        date: (c.onsetDate ?? c.recordedDate)?.slice(0, 10),
      })),
      immunizationsCounts: { total: records.immunizations.length },
      recentImmunizations: [...records.immunizations]
        .sort((a, b) => (b.occurrenceDate ?? "").localeCompare(a.occurrenceDate ?? ""))
        .slice(0, 12)
        .map((i) => ({ vaccine: i.vaccine, date: i.occurrenceDate?.slice(0, 10), status: i.status })),
      clinicalVitalsSummary: summarizeClinicalVitals(records, nowMs),
      visitsCounts: {
        total: sortedNotes.length,
        withBodyText: withBodyCount,
        metadataOnly: sortedNotes.length - withBodyCount,
      },
      recentVisits: sortedNotes.slice(0, 15).map((n) => ({
        id: n.id,
        date: n.date?.slice(0, 10),
        title: n.title,
        type: n.type,
        authors: n.authors,
        excerpt: n.text ? n.text.slice(0, 260).replace(/\s+/g, " ").trim() : undefined,
      })),
    },
    sleep: {
      available: allNights.length > 0,
      windows: {
        d7: computeSleepWindow(nights7, 7),
        d30: computeSleepWindow(nights30, 30),
        d90: computeSleepWindow(nights90, 90),
      },
      typicalBedtimeLocal: circularClockTime(bedtimes30),
      typicalWakeLocal: circularClockTime(waketimes30),
      weekdayMeanMinutes30d: weekdayDurs30.length ? Math.round(mean(weekdayDurs30)!) : null,
      weekendMeanMinutes30d: weekendDurs30.length ? Math.round(mean(weekendDurs30)!) : null,
      recentNights: allNights.slice(0, 10).map(({ date, v }) => {
        const det = (v.details ?? {}) as Record<string, unknown>;
        const st = (det.stageMinutes ?? {}) as Record<string, number>;
        const deepVal = typeof st.deep === "number" ? st.deep : typeof st.DEEP === "number" ? st.DEEP : undefined;
        const remVal = typeof st.rem === "number" ? st.rem : typeof st.REM === "number" ? st.REM : undefined;
        return {
          date,
          minutesAsleep: Math.round(v.value ?? 0),
          efficiencyPct: typeof det.sleepEfficiencyPercent === "number" ? det.sleepEfficiencyPercent : undefined,
          deepMinutes: deepVal,
          remMinutes: remVal,
          latencyMinutes: typeof det.minutesToFallAsleep === "number" ? det.minutesToFallAsleep : undefined,
          awakenings: typeof det.fullAwakeningsCount === "number" ? det.fullAwakeningsCount : undefined,
        };
      }),
    },
    exerciseAndCardio: {
      available: hasGoogleHealth,
      steps: {
        avgDaily7d: nonZeroSteps(stepsMap7).length ? Math.round(mean(nonZeroSteps(stepsMap7))!) : null,
        daysRecorded7d: nonZeroSteps(stepsMap7).length,
        avgDaily30d: nonZeroSteps(stepsMap30).length ? Math.round(mean(nonZeroSteps(stepsMap30))!) : null,
        daysRecorded30d: nonZeroSteps(stepsMap30).length,
        avgDaily90d: nonZeroSteps(stepsMap90).length ? Math.round(mean(nonZeroSteps(stepsMap90))!) : null,
        bestDay30d: bestStepDay30,
      },
      activeMinutes: {
        total7d: totalActive7,
        weeklyAvg30d: weeklyAvgActive30,
        vs150TargetPct: weeklyAvgActive30 !== null ? Math.round((weeklyAvgActive30 / 150) * 100) : null,
      },
      workouts: {
        count7d: workouts7.length,
        minutes7d: Math.round(workouts7.reduce((a, w) => a + (w.v.value ?? 0), 0)),
        count30d: workouts30.length,
        minutes30d: Math.round(workouts30.reduce((a, w) => a + (w.v.value ?? 0), 0)),
        count90d: workouts90.length,
        byActivity30d,
        recentSessions: workoutsAll.slice(0, 12).map(({ date, v }) => {
          const det = (v.details ?? {}) as Record<string, unknown>;
          const avgHrVal =
            typeof det.avgHeartRate === "number"
              ? det.avgHeartRate
              : typeof det.averageHeartRateBpm === "number"
                ? det.averageHeartRateBpm
                : undefined;
          const maxHrVal =
            typeof det.maxHeartRate === "number"
              ? det.maxHeartRate
              : typeof det.maxHeartRateBpm === "number"
                ? det.maxHeartRateBpm
                : undefined;
          return {
            date,
            activity: v.label || "Workout",
            minutes: Math.round(v.value ?? 0),
            calories: typeof det.caloriesKcal === "number" ? Math.round(det.caloriesKcal) : undefined,
            avgHr: avgHrVal !== undefined ? Math.round(avgHrVal) : undefined,
            maxHr: maxHrVal !== undefined ? Math.round(maxHrVal) : undefined,
          };
        }),
      },
      cardio: {
        latestHeartRate: latestHr
          ? { bpm: Math.round(latestHr.value!), at: latestHr.effectiveDate, device: latestHrDevice }
          : null,
        restingHr7d: rhr7,
        restingHr30d: rhr30,
        restingHr90d: rhr90,
        restingHrDelta7dVs90d: rhr7 !== null && rhr90 !== null ? round1(rhr7 - rhr90) : null,
        latestSpo2Pct: spo2Rows[0] ? { value: round1(spo2Rows[0].value!), date: spo2Rows[0].effectiveDate.slice(0, 10) } : null,
        latestWeight: weightRows[0]
          ? {
              value: round1(weightRows[0].value!),
              unit: weightRows[0].unit ?? "lbs",
              date: weightRows[0].effectiveDate.slice(0, 10),
            }
          : null,
      },
    },
    crossDomainPatterns: patterns,
  };
}

/** Generate dynamic quick-ask chips grounded in what sources/records actually exist for this profile. */
export function buildQuickPrompts(dossier: ProfileDossier): QuickPromptChip[] {
  const chips: QuickPromptChip[] = [];
  const name = dossier.displayName;
  const isSelf = dossier.profileId === DEFAULT_PROFILE_ID;
  const possess = isSelf ? "my" : `${name}'s`;

  if (dossier.sleep.available) {
    chips.push({
      label: "Sleep patterns",
      prompt: `How have ${possess} sleep duration, efficiency, and Deep/REM sleep trended over the last 7 and 30 days?`,
    });
  }
  if (dossier.exerciseAndCardio.available) {
    chips.push({
      label: "Exercise & resting HR",
      prompt: `Summarize ${possess} recent exercise habits, daily steps, active minutes, and resting heart-rate baseline.`,
    });
  }
  if (dossier.sources.hasEpic) {
    chips.push({
      label: "Active medications",
      prompt: `List ${possess} active medications with doses and note any recent medication changes.`,
    });
    chips.push({
      label: "Medical history & visits",
      prompt: `Give me a clear summary of ${possess} active conditions, allergies, clinical vitals, and recent doctor visits.`,
    });
  }
  if (dossier.sources.hasEpic && dossier.sleep.available) {
    chips.push({
      label: "Prep for next visit",
      prompt: `Help prepare for ${possess} next doctor appointment combining active medications, recent visits, and 30-day sleep & cardio trends.`,
    });
  }
  chips.push({
    label: "Explain this view",
    prompt: `Explain what stands out on the current dashboard view for ${name} in plain English.`,
  });
  return chips.slice(0, 5);
}
