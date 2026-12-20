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
import type { SyncState } from "../storage/db.js";
import { SEARCH_CATEGORIES, searchRecords, type SearchCategory } from "../storage/search.js";
import { ToolInputError } from "./sanitize.js";

export interface RecordReader {
  getAll(): NormalizedRecords;
  syncStates(): SyncState[];
}

export interface ToolContext {
  reader: RecordReader;
  now?: () => Date;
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

function envelope<T>(ctx: ToolContext, items: T[], extra: Record<string, unknown> = {}) {
  return {
    generatedAt: (ctx.now?.() ?? new Date()).toISOString(),
    count: items.length,
    items,
    lastSync: ctx.reader.syncStates().map((s) => ({ source: s.source, lastSyncAt: s.lastSyncAt })),
    ...extra,
  };
}

const byDateDesc = (a?: string, b?: string) => (b ?? "").localeCompare(a ?? "");

const inSources = (attr: SourceAttribution, sources?: readonly string[]) =>
  !sources || sources.length === 0 || sources.includes(attr.source);

/* ----------------------------- input schemas ------------------------------ */

export const inputSchemas = {
  get_patient_summary: {
    includeSources: z
      .array(z.enum(SOURCE_IDS))
      .max(SOURCE_IDS.length)
      .optional()
      .describe("Limit the summary to these sources (default: all connected sources)."),
  },
  list_medications: {
    status: z.enum(["active", "stopped", "all"]).optional().describe('Medication status filter (default "active").'),
  },
  list_conditions: {
    clinicalStatus: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z-]{2,32}$/)
      .optional()
      .describe('FHIR clinical status, e.g. "active", "resolved", "inactive", or "all" (default "all").'),
  },
  list_immunizations: {
    sinceDate: isoDate.optional().describe("Only include immunizations on/after this date (YYYY-MM-DD)."),
  },
  list_recent_vitals: {
    type: z.enum(VITAL_TYPES).optional().describe("Vital type filter (default: all types)."),
    days: z.number().int().min(1).max(365).optional().describe("Lookback window in days (default 30)."),
    limit: z.number().int().min(1).max(1000).optional().describe("Maximum rows (default 200)."),
  },
  get_visit_notes: {
    documentId: z
      .string()
      .regex(/^[A-Za-z0-9\-.]{1,64}$/)
      .optional()
      .describe("Return a single note by its DocumentReference id."),
    limit: z.number().int().min(1).max(50).optional().describe("Maximum notes when listing (default 5)."),
  },
  search_health_records: {
    query: z.string().trim().min(2).max(200).describe("Free-text search query."),
    category: z.enum(SEARCH_CATEGORIES as [SearchCategory, ...SearchCategory[]]).optional(),
    limit: z.number().int().min(1).max(100).optional().describe("Maximum results (default 20)."),
  },
  get_google_health_overview: {
    days: z.number().int().min(1).max(365).optional().describe("Lookback window in days (default 30)."),
  },
} as const;

type Args<K extends keyof typeof inputSchemas> = z.infer<z.ZodObject<(typeof inputSchemas)[K]>>;

/* -------------------------------- handlers -------------------------------- */

export const handlers = {
  get_patient_summary(ctx: ToolContext, args: Args<"get_patient_summary">) {
    const r = ctx.reader.getAll();
    const src = args.includeSources;
    const meds = r.medications.filter((m) => inSources(m.attribution, src));
    const conds = r.conditions.filter((c) => inSources(c.attribution, src));
    const allergies = r.allergies.filter((a) => inSources(a.attribution, src));
    const patient = r.patient && inSources(r.patient.attribution, src) ? r.patient : undefined;
    return {
      generatedAt: (ctx.now?.() ?? new Date()).toISOString(),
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
      lastSync: ctx.reader.syncStates().filter((s) => !src || src.includes(s.source as (typeof SOURCE_IDS)[number])),
      notice: NOTICE,
    };
  },

  list_medications(ctx: ToolContext, args: Args<"list_medications">) {
    const status = args.status ?? "active";
    const items = ctx.reader
      .getAll()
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
    return envelope(ctx, items, { filter: { status } });
  },

  list_conditions(ctx: ToolContext, args: Args<"list_conditions">) {
    const wanted = args.clinicalStatus ?? "all";
    const items = ctx.reader
      .getAll()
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
    return envelope(ctx, items, { filter: { clinicalStatus: wanted } });
  },

  list_immunizations(ctx: ToolContext, args: Args<"list_immunizations">) {
    const since = args.sinceDate;
    const items = ctx.reader
      .getAll()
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
    return envelope(ctx, items, { filter: { sinceDate: since ?? null } });
  },

  list_recent_vitals(ctx: ToolContext, args: Args<"list_recent_vitals">) {
    const days = args.days ?? 30;
    const limit = args.limit ?? 200;
    const cutoffMs = (ctx.now?.() ?? new Date()).getTime() - days * 86_400_000;
    const items = ctx.reader
      .getAll()
      .vitals.filter((v) => (!args.type || v.type === args.type) && Date.parse(v.effectiveDate) >= cutoffMs)
      .sort((a, b) => Date.parse(b.effectiveDate) - Date.parse(a.effectiveDate))
      .slice(0, limit)
      .map((v) => ({
        type: v.type,
        label: v.label,
        value: v.value,
        unit: v.unit,
        components: v.components,
        effectiveDate: v.effectiveDate,
        effectiveEnd: v.effectiveEnd,
        attribution: v.attribution,
      }));
    return envelope(ctx, items, { filter: { type: args.type ?? "all", days, limit } });
  },

  get_visit_notes(ctx: ToolContext, args: Args<"get_visit_notes">) {
    const notes = ctx.reader.getAll().notes.sort((a, b) => byDateDesc(a.date, b.date));
    if (args.documentId) {
      const note = notes.find((n) => n.id === args.documentId);
      if (!note) throw new ToolInputError(`No cached visit note with id "${args.documentId}"`);
      return envelope(ctx, [note]);
    }
    const limit = args.limit ?? 5;
    return envelope(ctx, notes.slice(0, limit), { filter: { limit } });
  },

  search_health_records(ctx: ToolContext, args: Args<"search_health_records">) {
    const hits = searchRecords(ctx.reader.getAll(), args.query, { category: args.category, limit: args.limit ?? 20 });
    return envelope(ctx, hits, { query: args.query, category: args.category ?? "all" });
  },

  get_google_health_overview(ctx: ToolContext, args: Args<"get_google_health_overview">) {
    const days = args.days ?? 30;
    const now = ctx.now?.() ?? new Date();
    const cutoffMs = now.getTime() - days * 86_400_000;
    const vitals = ctx.reader
      .getAll()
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
      daily: Array<{ date: string; value: number; samples: number }>;
    };

    const grouped = new Map<VitalType, typeof vitals>();
    for (const v of vitals) {
      const list = grouped.get(v.type);
      if (list) list.push(v);
      else grouped.set(v.type, [v]);
    }

    const round = (n: number) => Math.round(n * 100) / 100;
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
      metrics.push({
        type,
        label: latest.label,
        unit: latest.unit ?? "",
        aggregation: isAdditive ? "daily-sum" : "daily-average",
        latestValue: isAdditive && latestDay ? latestDay.value : round(latest.value!),
        latestDate: isAdditive && latestDay ? latestDay.date : latest.effectiveDate,
        count: list.length,
        min: round(min),
        max: round(max),
        average: round(isAdditive ? daily.reduce((s, d) => s + d.value, 0) / Math.max(daily.length, 1) : total / list.length),
        daily,
      });
    }

    metrics.sort((a, b) => a.type.localeCompare(b.type));

    return {
      generatedAt: now.toISOString(),
      windowDays: days,
      totalDataPoints: vitals.length,
      metrics,
      lastSync: ctx.reader
        .syncStates()
        .filter((s) => s.source === "google-health")
        .map((s) => ({ source: s.source, lastSyncAt: s.lastSyncAt, warnings: s.warnings })),
      notice: NOTICE,
    };
  },
};

export type ToolName = keyof typeof inputSchemas;

export const TOOL_METADATA: Record<ToolName, { title: string; description: string }> = {
  get_patient_summary: {
    title: "Patient summary",
    description:
      "Demographics, allergies, active condition/medication counts, and last sync timestamps from the local cache.",
  },
  list_medications: {
    title: "List medications",
    description: "Medication name, dose, frequency, prescriber, status, and FHIR reference id.",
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
      "Merged Epic vital-sign observations and Google Health v4 metrics (HR, resting HR, BP, SpO2, weight, sleep, steps, calories, active minutes, floors, workouts).",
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
      "Pre-aggregated Google Health summary (latest values, daily totals/averages, min/max, and daily trend series across steps, heart rate, resting HR, sleep, SpO2, weight, calories, active minutes, floors, and workouts).",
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
