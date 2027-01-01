/**
 * Read-only MCP tool definitions. Every tool:
 *  - validates input with Zod,
 *  - reads ONLY from the local encrypted cache (no network calls at tool time),
 *  - returns structured JSON with source attribution and timestamps,
 *  - is annotated readOnlyHint=true / destructiveHint=false.
 * There are no write, delete, or message-sending tools in v1.
 */
import { z } from "zod";
import type { NormalizedRecords, SourceAttribution, VitalType } from "../adapters/types.js";
import {
  DEFAULT_PROFILE_ID,
  PROFILE_ID_REGEX,
  mergeProfiles,
  normalizeProfileId,
  type ProfileDefinition,
} from "../profiles.js";
import type { SyncState } from "../storage/db.js";
import { SEARCH_CATEGORIES, searchRecords, type SearchCategory } from "../storage/search.js";
import { describeVitalInPlainEnglish, speakMinutes, speakTimes } from "../units-and-prose.js";
import { ToolInputError } from "./sanitize.js";

export interface RecordReader {
  getAll(profile?: string): NormalizedRecords;
  syncStates(profile?: string): SyncState[];
  listProfiles?(): string[];
}

export interface ToolContext {
  reader: RecordReader;
  profiles?: readonly ProfileDefinition[];
  /** Optional scoped profile allowlist enforced for profile-limited user sessions. */
  allowedProfiles?: readonly string[];
  now?: () => Date;
}

function resolveCtxProfile(ctx: ToolContext, raw?: string | null): string {
  if (raw !== undefined && raw !== null && raw.trim() !== "") {
    return normalizeProfileId(raw);
  }
  return ctx.allowedProfiles?.[0] ?? DEFAULT_PROFILE_ID;
}

export const NOTICE =
  "Data is read from your local ChartBridge cache. ChartBridge MCP is not a medical device and does not provide medical advice; verify clinical decisions with a licensed professional.";

const SOURCE_IDS = ["epic-fhir", "google-health"] as const;
const VITAL_TYPES = [
  "heart-rate",
  "resting-heart-rate",
  "blood-pressure",
  "spo2",
  "weight",
  "height",
  "bmi",
  "body-fat",
  "body-temperature",
  "respiratory-rate",
  "hrv",
  "sleep",
  "steps",
  "distance",
  "active-minutes",
  "calories",
  "floors",
  "heart-rate-zone",
  "exercise",
] as const satisfies readonly VitalType[];

const ADDITIVE_DAILY_TYPES = new Set<VitalType>([
  "steps",
  "distance",
  "active-minutes",
  "calories",
  "floors",
  "sleep",
  "exercise",
]);

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date");

const MEDICATION_ACTIVE = new Set(["active", "on-hold", "draft"]);
const MEDICATION_STOPPED = new Set(["stopped", "completed", "cancelled", "ended", "entered-in-error"]);

const profileParam = z
  .string()
  .trim()
  .toLowerCase()
  .regex(PROFILE_ID_REGEX, "Use lowercase letters, numbers, or hyphens (1-32 chars)")
  .optional()
  .describe('Optional profile id (e.g. "default" or "dahlia"). Omit for the primary profile.');

function envelope<T>(ctx: ToolContext, items: T[], extra: Record<string, unknown> = {}, profile = DEFAULT_PROFILE_ID) {
  return {
    generatedAt: (ctx.now?.() ?? new Date()).toISOString(),
    profile,
    count: items.length,
    items,
    lastSync: ctx.reader.syncStates(profile).map((s) => ({ source: s.source, lastSyncAt: s.lastSyncAt })),
    ...extra,
  };
}

const byDateDesc = (a?: string, b?: string) => (b ?? "").localeCompare(a ?? "");

const inSources = (attr: SourceAttribution, sources?: readonly string[]) =>
  !sources || sources.length === 0 || sources.includes(attr.source);

/* ----------------------------- input schemas ------------------------------ */

export const inputSchemas = {
  list_profiles: {},
  get_patient_summary: {
    profile: profileParam,
    includeSources: z
      .array(z.enum(SOURCE_IDS))
      .max(SOURCE_IDS.length)
      .optional()
      .describe("Limit the summary to these sources (default: all connected sources)."),
  },
  list_medications: {
    profile: profileParam,
    status: z.enum(["active", "stopped", "all"]).optional().describe('Medication status filter (default "active").'),
  },
  list_conditions: {
    profile: profileParam,
    clinicalStatus: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z-]{2,32}$/)
      .optional()
      .describe('FHIR clinical status, e.g. "active", "resolved", "inactive", or "all" (default "all").'),
  },
  list_immunizations: {
    profile: profileParam,
    sinceDate: isoDate.optional().describe("Only include immunizations on/after this date (YYYY-MM-DD)."),
  },
  list_recent_vitals: {
    profile: profileParam,
    type: z.enum(VITAL_TYPES).optional().describe("Vital type filter (default: all types)."),
    days: z.number().int().min(1).max(3650).optional().describe("Lookback window in days (default 30, up to 3650)."),
    limit: z.number().int().min(1).max(1000).optional().describe("Maximum rows (default 200)."),
  },
  get_visit_notes: {
    profile: profileParam,
    documentId: z
      .string()
      .regex(/^[A-Za-z0-9\-.]{1,64}$/)
      .optional()
      .describe("Return a single note by its DocumentReference id."),
    limit: z.number().int().min(1).max(50).optional().describe("Maximum notes when listing (default 5)."),
  },
  search_health_records: {
    profile: profileParam,
    query: z.string().trim().min(2).max(200).describe("Free-text search query."),
    category: z.enum(SEARCH_CATEGORIES as [SearchCategory, ...SearchCategory[]]).optional(),
    limit: z.number().int().min(1).max(100).optional().describe("Maximum results (default 20)."),
  },
  get_google_health_overview: {
    profile: profileParam,
    days: z.number().int().min(1).max(3650).optional().describe("Lookback window in days (default 30, up to 3650)."),
  },
  get_live_vitals: {
    profile: profileParam,
    tzOffsetMinutes: z
      .number()
      .int()
      .min(-840)
      .max(840)
      .optional()
      .describe("Timezone offset in minutes west of UTC (e.g. 360 for US Central Time, default 360)."),
  },
  query_vitals_range: {
    profile: profileParam,
    type: z.enum(VITAL_TYPES).describe("Metric type to inspect (e.g. heart-rate, sleep, exercise, steps, spo2)."),
    hoursBack: z.number().min(0.25).max(24 * 3650).optional().describe("Lookback window in hours from now (default 24)."),
    startIso: z.string().optional().describe("Optional ISO-8601 start timestamp (overrides hoursBack)."),
    endIso: z.string().optional().describe("Optional ISO-8601 end timestamp (default: now)."),
    bucketMinutes: z
      .number()
      .int()
      .min(1)
      .max(1440)
      .optional()
      .describe("Optional time-bucket size in minutes to summarize high-frequency readings (e.g. 5, 15, 60)."),
    limit: z.number().int().min(1).max(500).optional().describe("Maximum raw items returned (default 150)."),
  },
} as const;

type Args<K extends keyof typeof inputSchemas> = z.infer<z.ZodObject<(typeof inputSchemas)[K]>>;

/* -------------------------------- handlers -------------------------------- */

export const handlers = {
  list_profiles(ctx: ToolContext) {
    const discovered = ctx.reader.listProfiles?.() ?? [];
    const allowedSet = ctx.allowedProfiles ? new Set(ctx.allowedProfiles) : undefined;
    const merged = mergeProfiles(ctx.profiles ?? [], discovered);
    const visible = allowedSet ? merged.filter((p) => allowedSet.has(p.id)) : merged;
    const profiles = visible.map((p) => {
      const states = ctx.reader.syncStates(p.id);
      return {
        id: p.id,
        label: p.label,
        isDefault: p.isDefault,
        sources: states.map((s) => ({ source: s.source, lastSyncAt: s.lastSyncAt })),
      };
    });
    return {
      generatedAt: (ctx.now?.() ?? new Date()).toISOString(),
      count: profiles.length,
      profiles,
      notice: NOTICE,
    };
  },

  get_patient_summary(ctx: ToolContext, args: Args<"get_patient_summary">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const r = ctx.reader.getAll(profile);
    const src = args.includeSources;
    const meds = r.medications.filter((m) => inSources(m.attribution, src));
    const conds = r.conditions.filter((c) => inSources(c.attribution, src));
    const allergies = r.allergies.filter((a) => inSources(a.attribution, src));
    const patient = r.patient && inSources(r.patient.attribution, src) ? r.patient : undefined;
    return {
      generatedAt: (ctx.now?.() ?? new Date()).toISOString(),
      profile,
      demographics: patient ?? null,
      allergies: allergies.map((a) => ({
        substance: a.substance,
        criticality: a.criticality,
        clinicalStatus: a.clinicalStatus,
        reactions: a.reactions,
        attribution: a.attribution,
      })),
      counts: {
        activeConditions: conds.filter((c) => (c.clinicalStatus ?? "active") === "active").length,
        activeMedications: meds.filter((m) => MEDICATION_ACTIVE.has(m.status)).length,
        immunizations: r.immunizations.filter((i) => inSources(i.attribution, src)).length,
        vitals: r.vitals.filter((v) => inSources(v.attribution, src)).length,
        notes: r.notes.filter((n) => inSources(n.attribution, src)).length,
      },
      lastSync: ctx.reader.syncStates(profile).filter((s) => !src || src.includes(s.source as (typeof SOURCE_IDS)[number])),
      notice: NOTICE,
    };
  },

  list_medications(ctx: ToolContext, args: Args<"list_medications">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const status = args.status ?? "active";
    const items = ctx.reader
      .getAll(profile)
      .medications.filter((m) =>
        status === "all" ? true : status === "active" ? MEDICATION_ACTIVE.has(m.status) : MEDICATION_STOPPED.has(m.status),
      )
      .sort((a, b) => byDateDesc(a.authoredOn, b.authoredOn))
      .map((m) => ({
        name: m.name,
        dose: m.dose,
        frequency: m.frequency,
        route: m.route,
        prescriber: m.prescriber,
        status: m.status,
        authoredOn: m.authoredOn,
        codes: m.codes,
        fhirReference: m.attribution.sourceRef,
        attribution: m.attribution,
      }));
    return envelope(ctx, items, { filter: { status } }, profile);
  },

  list_conditions(ctx: ToolContext, args: Args<"list_conditions">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const wanted = args.clinicalStatus ?? "all";
    const items = ctx.reader
      .getAll(profile)
      .conditions.filter((c) => wanted === "all" || c.clinicalStatus === wanted)
      .sort((a, b) => byDateDesc(a.onsetDate ?? a.recordedDate, b.onsetDate ?? b.recordedDate))
      .map((c) => ({
        display: c.display,
        icd10: c.codes.filter((x) => x.system?.includes("icd-10")).map((x) => x.code),
        snomed: c.codes.filter((x) => x.system?.includes("snomed")).map((x) => x.code),
        clinicalStatus: c.clinicalStatus,
        verificationStatus: c.verificationStatus,
        onsetDate: c.onsetDate,
        recordedDate: c.recordedDate,
        attribution: c.attribution,
      }));
    return envelope(ctx, items, { filter: { clinicalStatus: wanted } }, profile);
  },

  list_immunizations(ctx: ToolContext, args: Args<"list_immunizations">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const since = args.sinceDate;
    const items = ctx.reader
      .getAll(profile)
      .immunizations.filter((i) => !since || (i.occurrenceDate ?? "") >= since)
      .sort((a, b) => byDateDesc(a.occurrenceDate, b.occurrenceDate))
      .map((i) => ({
        vaccine: i.vaccine,
        cvxCode: i.cvxCode,
        occurrenceDate: i.occurrenceDate,
        status: i.status,
        lotNumber: i.lotNumber,
        expirationDate: i.expirationDate,
        attribution: i.attribution,
      }));
    return envelope(ctx, items, { filter: { sinceDate: since ?? null } }, profile);
  },

  list_recent_vitals(ctx: ToolContext, args: Args<"list_recent_vitals">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const days = args.days ?? 30;
    const limit = args.limit ?? 200;
    const cutoffMs = (ctx.now?.() ?? new Date()).getTime() - days * 86_400_000;
    const items = ctx.reader
      .getAll(profile)
      .vitals.filter((v) => (!args.type || v.type === args.type) && Date.parse(v.effectiveDate) >= cutoffMs)
      .sort((a, b) => Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate))
      .slice(0, limit)
      .map((v) => ({
        type: v.type,
        label: v.label,
        value: v.value,
        unit: v.unit,
        components: v.components,
        spokenSummary: describeVitalInPlainEnglish(v),
        effectiveDate: v.effectiveDate,
        effectiveEnd: v.effectiveEnd,
        attribution: v.attribution,
      }));
    return envelope(ctx, items, { filter: { type: args.type ?? "all", days, limit } }, profile);
  },

  get_visit_notes(ctx: ToolContext, args: Args<"get_visit_notes">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const notes = ctx.reader.getAll(profile).notes.sort((a, b) => byDateDesc(a.date, b.date));
    if (args.documentId) {
      const note = notes.find((n) => n.id === args.documentId);
      if (!note) throw new ToolInputError(`No cached visit note with id "${args.documentId}"`);
      return envelope(ctx, [note], {}, profile);
    }
    const limit = args.limit ?? 5;
    return envelope(ctx, notes.slice(0, limit), { filter: { limit } }, profile);
  },

  search_health_records(ctx: ToolContext, args: Args<"search_health_records">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const hits = searchRecords(ctx.reader.getAll(profile), args.query, { category: args.category, limit: args.limit ?? 20 });
    return envelope(ctx, hits, { query: args.query, category: args.category ?? "all" }, profile);
  },

  get_google_health_overview(ctx: ToolContext, args: Args<"get_google_health_overview">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const days = args.days ?? 30;
    const now = ctx.now?.() ?? new Date();
    const cutoffMs = now.getTime() - days * 86_400_000;
    const vitals = ctx.reader
      .getAll(profile)
      .vitals.filter(
        (v) =>
          v.attribution.source === "google-health" &&
          v.value !== undefined &&
          Date.parse(v.effectiveDate) >= cutoffMs,
      )
      .sort((a, b) => Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate));

    type MetricBucket = {
      type: VitalType;
      label: string;
      unit: string;
      aggregation: "daily-sum" | "daily-average";
      latestValue: number;
      latestDate: string;
      count: number;
      min: number;
      max: number;
      average: number;
      spokenSummary: string;
      daily: Array<{ date: string; value: number; samples: number }>;
    };

    const grouped = new Map<VitalType, typeof vitals>();
    for (const v of vitals) {
      const list = grouped.get(v.type);
      if (list) list.push(v);
      else grouped.set(v.type, [v]);
    }

    const round = (n: number) => Math.round(n * 100) / 100;
    const fmtBucketSpoken = (type: VitalType, label: string, unit: string, avg: number, latestVal: number): string => {
      if (unit === "min") {
        return `${label} averaged ${speakMinutes(avg)} (most recently ${speakMinutes(latestVal)}).`;
      }
      if (type === "weight" || unit === "lbs") {
        return `Body weight averaged ${Math.round(avg * 10) / 10} pounds (most recently ${Math.round(latestVal * 10) / 10} pounds).`;
      }
      if (type === "distance" || unit === "miles") {
        return `Distance averaged ${round(avg)} miles (most recently ${round(latestVal)} miles).`;
      }
      if (type === "calories" || unit === "calories") {
        return `Energy used averaged ${Math.round(avg).toLocaleString("en-US")} calories per day (most recently ${Math.round(latestVal).toLocaleString("en-US")} calories).`;
      }
      if (type === "steps") {
        return `Daily steps averaged ${Math.round(avg).toLocaleString("en-US")} steps (most recently ${Math.round(latestVal).toLocaleString("en-US")} steps).`;
      }
      if (type === "heart-rate" || type === "resting-heart-rate") {
        return `${label} averaged ${Math.round(avg)} beats a minute (most recently ${Math.round(latestVal)} beats a minute).`;
      }
      return `${label} averaged ${round(avg)}${unit ? ` ${unit}` : ""} (most recently ${round(latestVal)}${unit ? ` ${unit}` : ""}).`;
    };
    const metrics: MetricBucket[] = [];

    for (const [type, list] of grouped.entries()) {
      const isAdditive = ADDITIVE_DAILY_TYPES.has(type);
      const byDay = new Map<string, { sum: number; samples: number }>();
      let min = Infinity;
      let max = -Infinity;
      let total = 0;

      for (const item of list) {
        const val = item.value!;
        if (val < min) min = val;
        if (val > max) max = val;
        total += val;
        const day = item.effectiveDate.slice(0, 10);
        const entry = byDay.get(day);
        if (entry) {
          entry.sum += val;
          entry.samples += 1;
        } else {
          byDay.set(day, { sum: val, samples: 1 });
        }
      }

      const daily = [...byDay.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, agg]) => ({
          date,
          value: round(isAdditive ? agg.sum : agg.sum / agg.samples),
          samples: agg.samples,
        }));

      const latest = list[0]!;
      const latestDay = daily[daily.length - 1];
      const latestValue = isAdditive && latestDay ? latestDay.value : round(latest.value!);
      const average = round(
        isAdditive ? daily.reduce((s, d) => s + d.value, 0) / Math.max(daily.length, 1) : total / list.length,
      );
      const unitStr = latest.unit ?? "";
      metrics.push({
        type,
        label: latest.label,
        unit: unitStr,
        aggregation: isAdditive ? "daily-sum" : "daily-average",
        latestValue,
        latestDate: isAdditive && latestDay ? latestDay.date : latest.effectiveDate,
        count: list.length,
        min: round(min),
        max: round(max),
        average,
        spokenSummary: fmtBucketSpoken(type, latest.label, unitStr, average, latestValue),
        daily,
      });
    }

    metrics.sort((a, b) => a.type.localeCompare(b.type));

    return {
      generatedAt: now.toISOString(),
      profile,
      windowDays: days,
      totalDataPoints: vitals.length,
      metrics,
      lastSync: ctx.reader
        .syncStates(profile)
        .filter((s) => s.source === "google-health")
        .map((s) => ({ source: s.source, lastSyncAt: s.lastSyncAt, warnings: s.warnings })),
      notice: NOTICE,
    };
  },

  get_live_vitals(ctx: ToolContext, args: Args<"get_live_vitals">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    return {
      ...buildLiveVitalsSnapshot(ctx, args.tzOffsetMinutes ?? 360, 0, profile),
      notice: NOTICE,
    };
  },

  query_vitals_range(ctx: ToolContext, args: Args<"query_vitals_range">) {
    const profile = resolveCtxProfile(ctx, args.profile);
    const now = ctx.now?.() ?? new Date();
    const endMs = args.endIso && !Number.isNaN(Date.parse(args.endIso)) ? Date.parse(args.endIso) : now.getTime();
    const hoursBack = args.hoursBack ?? 24;
    const startMs =
      args.startIso && !Number.isNaN(Date.parse(args.startIso))
        ? Date.parse(args.startIso)
        : endMs - hoursBack * 3_600_000;
    const limit = args.limit ?? 150;

    const matching = ctx.reader
      .getAll(profile)
      .vitals.filter((v) => {
        if (v.type !== args.type) return false;
        const ts = Date.parse(v.effectiveDate);
        if (Number.isNaN(ts)) return false;
        const endTs = v.effectiveEnd && !Number.isNaN(Date.parse(v.effectiveEnd)) ? Date.parse(v.effectiveEnd) : ts;
        return endTs >= startMs && ts <= endMs;
      })
      .sort((a, b) => Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate));

    const numericVals = matching.map((v) => v.value).filter((x): x is number => x !== undefined);
    const round = (n: number) => Math.round(n * 100) / 100;
    const stats = numericVals.length
      ? {
          count: numericVals.length,
          min: round(Math.min(...numericVals)),
          max: round(Math.max(...numericVals)),
          avg: round(numericVals.reduce((a, b) => a + b, 0) / numericVals.length),
          total: round(numericVals.reduce((a, b) => a + b, 0)),
        }
      : { count: 0, min: null, max: null, avg: null, total: 0 };

    let buckets: Array<{ start: string; end: string; count: number; min: number; max: number; avg: number; sum: number }> | undefined;
    if (args.bucketMinutes && matching.length > 0) {
      const bucketMs = args.bucketMinutes * 60_000;
      const map = new Map<number, number[]>();
      for (const item of matching) {
        if (item.value === undefined) continue;
        const ts = Date.parse(item.effectiveDate);
        const slot = Math.floor(ts / bucketMs) * bucketMs;
        const arr = map.get(slot);
        if (arr) arr.push(item.value);
        else map.set(slot, [item.value]);
      }
      buckets = [...map.entries()]
        .sort(([a], [b]) => a - b)
        .map(([slot, vals]) => ({
          start: new Date(slot).toISOString(),
          end: new Date(slot + bucketMs).toISOString(),
          count: vals.length,
          min: round(Math.min(...vals)),
          max: round(Math.max(...vals)),
          avg: round(vals.reduce((a, b) => a + b, 0) / vals.length),
          sum: round(vals.reduce((a, b) => a + b, 0)),
        }));
    }

    const items = matching.slice(0, limit).map((v) => ({
      type: v.type,
      label: v.label,
      value: v.value,
      unit: v.unit,
      components: v.components,
      details: v.details,
      spokenSummary: describeVitalInPlainEnglish(v),
      effectiveDate: v.effectiveDate,
      effectiveEnd: v.effectiveEnd,
      attribution: v.attribution,
    }));

    return envelope(
      ctx,
      items,
      {
        type: args.type,
        range: { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() },
        totalMatching: matching.length,
        stats,
        buckets,
        notice: NOTICE,
      },
      profile,
    );
  },
};

export type ToolName = keyof typeof inputSchemas;

export const TOOL_METADATA: Record<ToolName, { title: string; description: string }> = {
  list_profiles: {
    title: "List profiles",
    description:
      'List available ChartBridge health profiles (e.g. "default" / Primary and any secondary profiles such as "dahlia") and their last sync times.',
  },
  get_patient_summary: {
    title: "Patient summary",
    description:
      "Demographics, allergies, active condition/medication counts, and last sync timestamps from the local cache.",
  },
  list_medications: {
    title: "List medications",
    description: "Medication name, dose, humanized frequency, prescriber, status, and FHIR reference id.",
  },
  list_conditions: {
    title: "List conditions",
    description: "Condition display text, ICD-10/SNOMED codes, onset date, and verification status.",
  },
  list_immunizations: {
    title: "List immunizations",
    description: "Vaccine name, CVX code, administration date, status, and lot metadata if present.",
  },
  list_recent_vitals: {
    title: "Recent vitals",
    description:
      "Merged Epic vital-sign observations and Google Health v4 metrics normalized to US/English units (pounds, miles, feet & inches, °F, calories, beats/min) with ready-to-speak plain-English `spokenSummary` sentences.",
  },
  get_visit_notes: {
    title: "Visit notes",
    description: "Clinical note titles, dates, authors, and sanitized text extracted from DocumentReference.",
  },
  search_health_records: {
    title: "Search health records",
    description: "Ranked local full-text matches across cached conditions, meds, allergies, immunizations, vitals, and notes.",
  },
  get_google_health_overview: {
    title: "Google Health overview",
    description:
      "Pre-aggregated Google Health summary in US/English units (latest values, daily totals/averages, min/max, plain-English `spokenSummary`, and daily trend series across steps, miles, heart rate, resting HR, sleep, SpO2, weight in lbs, calories, active minutes, floors, and workouts).",
  },
  get_live_vitals: {
    title: "Live today vitals",
    description:
      "Latest heart rate, today's heart-rate range, today's total steps & hourly breakdown, active minutes, calories, floors, resting HR, SpO2, last sleep, and a conversational `spokenSummary` — ideal for voice or chat assistants answering 'What is my heart rate right now?' or 'How did I sleep?'.",
  },
  query_vitals_range: {
    title: "Granular vitals & sessions by time range",
    description:
      "Query exact timestamped readings in US/English units with natural-language `spokenSummary` explanations for every sleep night, workout (miles, calories, heart rate), and vital check-in.",
  },
};

export const TOOL_NAMES = Object.keys(inputSchemas) as ToolName[];

/** Validate raw args and run a tool. Used by the MCP server and by tests. */
export function runTool(name: ToolName, ctx: ToolContext, rawArgs: unknown): unknown {
  const schema = z.object(inputSchemas[name]).strict();
  const parsed = schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new ToolInputError(
      `Invalid arguments for ${name}: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join("; ")}`,
    );
  }
  const handler = handlers[name] as (c: ToolContext, a: unknown) => unknown;
  return handler(ctx, parsed.data);
}

/**
 * Computes a Pixel-Watch / Google-Health-style "Live Today" snapshot in the viewer's local timezone:
 * latest heart rate + today's intraday HR curve, today's total steps + 24 hourly step bars,
 * plus today's calories, active minutes, floors, SpO2, resting HR, and latest sleep.
 */
export function buildLiveVitalsSnapshot(
  ctx: ToolContext,
  tzOffsetMinutes = 0,
  autoSyncSeconds = 0,
  profile?: string,
) {
  const prof = resolveCtxProfile(ctx, profile);
  const now = ctx.now?.() ?? new Date();
  const clampedOffset = Math.max(-840, Math.min(840, Math.trunc(tzOffsetMinutes)));
  const localDayKey = (iso: string): string => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return iso.slice(0, 10);
    return new Date(ms - clampedOffset * 60_000).toISOString().slice(0, 10);
  };
  const localHour = (iso: string): number | undefined => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return undefined;
    return new Date(ms - clampedOffset * 60_000).getUTCHours();
  };

  const today = localDayKey(now.toISOString());
  const isRollupVital = (v: (typeof vitals)[number]): boolean => Boolean(v.details?.rollupWindow);
  const vitals = ctx.reader
    .getAll(prof)
    .vitals.filter((v) => v.attribution.source === "google-health" && v.value !== undefined)
    .sort((a, b) => {
      const diff = Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate);
      if (diff !== 0) return diff;
      // On exact timestamp ties, prefer an instantaneous raw measurement over a 5-minute rollup average.
      return Number(isRollupVital(a)) - Number(isRollupVital(b));
    });

  const hrAll = vitals.filter((v) => v.type === "heart-rate");
  const latestHr = hrAll[0];
  const todayHrRaw = hrAll
    .filter((v) => localDayKey(v.effectiveDate) === today)
    .sort((a, b) => {
      const diff = Date.parse(a.effectiveDate) - Date.parse(b.effectiveDate);
      if (diff !== 0) return diff;
      return Number(isRollupVital(b)) - Number(isRollupVital(a));
    });

  const hrValues = todayHrRaw.map((v) => v.value!);
  let hrMin = Infinity;
  let hrMax = -Infinity;
  for (const v of todayHrRaw) {
    const val = v.value!;
    const low = typeof v.details?.minBpm === "number" ? Math.min(val, v.details.minBpm) : val;
    const high = typeof v.details?.maxBpm === "number" ? Math.max(val, v.details.maxBpm) : val;
    if (low < hrMin) hrMin = low;
    if (high > hrMax) hrMax = high;
  }

  // Keep up to 120 points spanning the full day (collapsing dense 1-second raw tails into
  // 5-minute slots while always retaining the first and very latest reading of the day).
  let chartHrSource = todayHrRaw;
  if (todayHrRaw.length > 120) {
    const bySlot = new Map<number, (typeof todayHrRaw)[number]>();
    for (const v of todayHrRaw) {
      const ts = Date.parse(v.effectiveDate);
      const slot = Number.isNaN(ts) ? bySlot.size : Math.floor(ts / 300_000);
      // Latest item in chronological iteration wins each 5-minute slot (preserving raw reading at the tail).
      bySlot.set(slot, v);
    }
    const slotted = [...bySlot.entries()].sort(([a], [b]) => a - b).map(([, v]) => v);
    if (slotted.length <= 120) {
      chartHrSource = slotted;
    } else {
      const sampled: typeof todayHrRaw = [];
      for (let i = 0; i < 120; i++) {
        const idx = Math.min(slotted.length - 1, Math.round((i / 119) * (slotted.length - 1)));
        sampled.push(slotted[idx]!);
      }
      chartHrSource = sampled;
    }
  }

  const todayHeartRate = {
    count: hrValues.length,
    min: hrValues.length ? Math.round(hrMin) : null,
    max: hrValues.length ? Math.round(hrMax) : null,
    avg: hrValues.length ? Math.round(hrValues.reduce((s, x) => s + x, 0) / hrValues.length) : null,
    points: chartHrSource.map((v) => ({ time: v.effectiveDate, value: Math.round(v.value!) })),
  };

  const todayStepsRaw = vitals.filter((v) => v.type === "steps" && localDayKey(v.effectiveDate) === today);
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, steps: 0 }));
  let todayStepsTotal = 0;
  for (const s of todayStepsRaw) {
    todayStepsTotal += s.value!;
    const h = localHour(s.effectiveDate);
    if (h !== undefined) hourly[h]!.steps += Math.round(s.value!);
  }

  const sumToday = (type: string): number | null => {
    const matches = vitals.filter((v) => v.type === type && localDayKey(v.effectiveDate) === today);
    if (matches.length === 0) return null;
    return Math.round(matches.reduce((acc, x) => acc + x.value!, 0));
  };
  const latestOf = (type: string) => {
    const item = vitals.find((v) => v.type === type);
    return item ? { value: Math.round(item.value! * 10) / 10, unit: item.unit ?? "", timestamp: item.effectiveDate } : null;
  };

  const latestSleepVital = vitals.find((v) => v.type === "sleep");
  const latestSleepDet = latestSleepVital?.details;
  const latestSleep = latestSleepVital
    ? {
        value: Math.round(latestSleepVital.value! * 10) / 10,
        unit: latestSleepVital.unit ?? "",
        timestamp: latestSleepVital.effectiveDate,
        spokenSummary: describeVitalInPlainEnglish(latestSleepVital),
        ...(latestSleepDet
          ? {
              efficiencyPercent:
                typeof latestSleepDet.sleepEfficiencyPercent === "number"
                  ? latestSleepDet.sleepEfficiencyPercent
                  : typeof latestSleepDet.minutesAsleep === "number" &&
                      typeof latestSleepDet.minutesInBed === "number" &&
                      latestSleepDet.minutesInBed > 0
                    ? Math.max(0, Math.min(100, Math.round((latestSleepDet.minutesAsleep / latestSleepDet.minutesInBed) * 100)))
                    : undefined,
              minutesInBed: typeof latestSleepDet.minutesInBed === "number" ? latestSleepDet.minutesInBed : undefined,
              minutesAwake: typeof latestSleepDet.minutesAwake === "number" ? latestSleepDet.minutesAwake : undefined,
              fullAwakeningsCount:
                typeof latestSleepDet.fullAwakeningsCount === "number"
                  ? latestSleepDet.fullAwakeningsCount
                  : typeof latestSleepDet.awakeCount === "number"
                    ? latestSleepDet.awakeCount
                    : undefined,
              shortAwakeningsCount:
                typeof latestSleepDet.shortAwakeningsCount === "number" ? latestSleepDet.shortAwakeningsCount : undefined,
              shortAwakeningsMinutes:
                typeof latestSleepDet.shortAwakeningsMinutes === "number" ? latestSleepDet.shortAwakeningsMinutes : undefined,
              restorativeMinutes:
                typeof latestSleepDet.restorativeMinutes === "number" ? latestSleepDet.restorativeMinutes : undefined,
              restorativePercent:
                typeof latestSleepDet.restorativePercent === "number" ? latestSleepDet.restorativePercent : undefined,
              timeToFirstDeepOrRemMinutes:
                typeof latestSleepDet.timeToFirstDeepOrRemMinutes === "number"
                  ? latestSleepDet.timeToFirstDeepOrRemMinutes
                  : undefined,
              stageMinutes: latestSleepDet.stageMinutes,
            }
          : {}),
      }
    : null;

  const todayCalories = sumToday("calories");
  const todayActiveMinutes = sumToday("active-minutes");
  const todayFloors = sumToday("floors");
  const latestRestingHr = latestOf("resting-heart-rate");
  const latestSpo2 = latestOf("spo2");

  const spokenBits: string[] = [];
  if (latestHr) {
    spokenBits.push(`Your most recent heartbeat check-in was ${Math.round(latestHr.value!)} beats a minute.`);
  }
  if (todayStepsTotal > 0 || todayActiveMinutes || todayCalories) {
    const moveParts: string[] = [`taken ${Math.round(todayStepsTotal).toLocaleString("en-US")} steps`];
    if (todayActiveMinutes) moveParts.push(`moved briskly for ${speakMinutes(todayActiveMinutes)}`);
    if (todayCalories) moveParts.push(`used about ${todayCalories.toLocaleString("en-US")} calories of energy`);
    spokenBits.push(`Today you have ${moveParts.join(", ")}.`);
  }
  if (latestRestingHr) {
    spokenBits.push(`While resting quietly, your heart beats around ${Math.round(latestRestingHr.value)} times a minute.`);
  }
  if (latestSleep) {
    spokenBits.push(
      `Last night you slept for ${speakMinutes(latestSleep.value)}${typeof latestSleep.fullAwakeningsCount === "number" ? ` and woke up all the way ${speakTimes(latestSleep.fullAwakeningsCount)}` : ""}.`,
    );
  }

  const googleSync = ctx.reader.syncStates(prof).find((s) => s.source === "google-health");
  return {
    generatedAt: now.toISOString(),
    profile: prof,
    today,
    autoSyncSeconds,
    lastSyncAt: googleSync?.lastSyncAt ?? null,
    spokenSummary: spokenBits.join(" "),
    latestHeartRate: latestHr
      ? { value: Math.round(latestHr.value!), unit: latestHr.unit ?? "beats/min", timestamp: latestHr.effectiveDate }
      : null,
    todayHeartRate,
    todaySteps: {
      total: Math.round(todayStepsTotal),
      goal: 10_000,
      hourly,
    },
    todayCalories,
    todayActiveMinutes,
    todayFloors,
    latestRestingHr,
    latestSpo2,
    latestSleep,
  };
}
