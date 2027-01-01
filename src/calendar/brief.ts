/**
 * Opt-in private Google Calendar "Daily Health Brief" bridge for Google Home / Nest Hub voice queries.
 *
 * - Strictly opt-in (`CHARTBRIDGE_CALENDAR_BRIEF_ENABLED=true`, default false).
 * - Wearable vitals summary ONLY (sleep, resting HR, SpO2, steps, active minutes, workouts) —
 *   NEVER includes clinical/Epic EHR records (medications, conditions, allergies, clinical notes).
 * - Private, non-shared, transparent ("Free"), silent (no reminders), zero attendees.
 * - Uses deterministic base32hex event IDs so repeated syncs update the same day's event in place.
 * - Zero external dependencies; calls only allowlisted `www.googleapis.com`.
 */
import { createHash } from "node:crypto";
import type { FetchLike } from "../auth/oauth.js";
import type { Vital } from "../adapters/types.js";
import { DEFAULT_PROFILE_ID, normalizeProfileId } from "../profiles.js";
import type { HealthCache } from "../storage/db.js";
import { speakMinutes, speakTimes } from "../units-and-prose.js";

export const GOOGLE_CALENDAR_BRIEF_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const GOOGLE_CALENDAR_API_BASE = "https://www.googleapis.com/calendar/v3";

export interface DailyHealthBrief {
  profile: string;
  dateYmd: string;
  nextDateYmd: string;
  eventId: string;
  summary: string;
  description: string;
}

/** Format a Date as YYYY-MM-DD in the requested IANA timeZone (or local system timezone). */
export function formatDateYmd(date: Date, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? String(date.getUTCFullYear());
  const m = parts.find((p) => p.type === "month")?.value ?? String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = parts.find((p) => p.type === "day")?.value ?? String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addOneDayYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + 1));
  return dt.toISOString().slice(0, 10);
}

/**
 * Deterministic Google Calendar event ID (must use only base32hex chars `[a-v0-9]`, length 5–1024).
 * Hex `[0-9a-f]` is a strict subset of `[a-v0-9]`.
 */
export function briefEventId(profile: string, dateYmd: string): string {
  const norm = normalizeProfileId(profile);
  const digest = createHash("sha256").update(`chartbridge-health-brief:${norm}:${dateYmd}`).digest("hex").slice(0, 24);
  return `cb00${digest}`;
}

function fmtHoursMin(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

function sortNewest(vitals: Vital[]): Vital[] {
  return [...vitals]
    .filter((v) => v.value !== undefined && v.effectiveDate)
    .sort((a, b) => (b.effectiveDate ?? "").localeCompare(a.effectiveDate ?? ""));
}

/**
 * Build a compact, voice-friendly daily wearable summary for the given profile.
 * Strictly excludes all Epic/clinical EHR records (medications, conditions, allergies, notes).
 */
export function buildDailyHealthBrief(
  reader: Pick<HealthCache, "list">,
  opts: { profile?: string; profileLabel?: string; now?: Date; timeZone?: string } = {},
): DailyHealthBrief {
  const profile = normalizeProfileId(opts.profile);
  const now = opts.now ?? new Date();
  const dateYmd = formatDateYmd(now, opts.timeZone);
  const nextDateYmd = addOneDayYmd(dateYmd);
  const vitals = sortNewest(reader.list("vital", "google-health", profile));

  const latestSleep = vitals.find((v) => v.type === "sleep");
  const latestRhr = vitals.find((v) => v.type === "resting-heart-rate");
  const latestSpo2 = vitals.find((v) => v.type === "spo2");
  const latestHr = vitals.find((v) => v.type === "heart-rate");

  // Compute today's steps & active minutes (falling back to yesterday if morning has 0).
  const yesterdayYmd = formatDateYmd(new Date(now.getTime() - 86_400_000), opts.timeZone);
  const sumForDay = (type: string, day: string): number =>
    Math.round(
      vitals
        .filter((v) => v.type === type && v.effectiveDate && formatDateYmd(new Date(v.effectiveDate), opts.timeZone) === day)
        .reduce((acc, v) => acc + (v.value ?? 0), 0),
    );

  const todaySteps = sumForDay("steps", dateYmd);
  const yesterdaySteps = sumForDay("steps", yesterdayYmd);
  const todayActive = sumForDay("active-minutes", dateYmd);
  const yesterdayActive = sumForDay("active-minutes", yesterdayYmd);

  const recentWorkouts = vitals
    .filter((v) => v.type === "exercise" && v.effectiveDate && now.getTime() - Date.parse(v.effectiveDate) <= 36 * 3_600_000)
    .slice(0, 3);

  const titleParts: string[] = [];
  const lines: string[] = [];
  const headerTag = profile === DEFAULT_PROFILE_ID ? "ChartBridge Health Brief" : `ChartBridge Health Brief (${opts.profileLabel ?? profile})`;

  if (latestSleep && latestSleep.value !== undefined) {
    const det = latestSleep.details ?? {};
    const asleepCompact = fmtHoursMin(latestSleep.value);
    const asleepSpoken = speakMinutes(latestSleep.value);
    const eff = typeof det.sleepEfficiencyPercent === "number" ? det.sleepEfficiencyPercent : undefined;
    titleParts.push(`Sleep ${asleepCompact}${eff !== undefined ? ` (${eff}% asleep)` : ""}`);

    const stageMin = (det.stageMinutes as Record<string, number> | undefined) ?? {};
    const deep = stageMin.deep ?? stageMin.DEEP ?? 0;
    const rem = stageMin.rem ?? stageMin.REM ?? 0;
    const light = stageMin.light ?? stageMin.LIGHT ?? 0;
    let sleepSentence = `Sleep: You slept for ${asleepSpoken}`;
    if (typeof det.minutesInBed === "number") {
      sleepSentence += ` out of ${speakMinutes(det.minutesInBed)} in bed`;
    }
    if (eff !== undefined) {
      sleepSentence += ` (${eff}% of your bed time fast asleep)`;
    }
    sleepSentence += ".";
    if (deep || rem || light) {
      sleepSentence += ` Your body got ${speakMinutes(deep)} of deep recharging sleep, ${speakMinutes(rem)} of dreaming sleep, and ${speakMinutes(light)} of cozy light sleep.`;
    }
    const fullAwake = typeof det.fullAwakeningsCount === "number" ? det.fullAwakeningsCount : typeof det.awakeCount === "number" ? det.awakeCount : undefined;
    if (fullAwake !== undefined) {
      sleepSentence += fullAwake === 0
        ? " You slept right through without waking up all the way."
        : ` You woke up all the way ${speakTimes(fullAwake)}.`;
    }
    lines.push(sleepSentence);
  } else {
    lines.push("Sleep: No recent night of sleep has been shared from your watch yet.");
  }

  const vitalSentences: string[] = [];
  if (latestRhr && latestRhr.value !== undefined) {
    const rhr = Math.round(latestRhr.value);
    titleParts.push(`Resting heart ${rhr} beats/min`);
    vitalSentences.push(`While resting quietly, your heart beat ${rhr} times a minute.`);
  }
  if (latestSpo2 && latestSpo2.value !== undefined) {
    vitalSentences.push(`Your blood oxygen was ${Math.round(latestSpo2.value * 10) / 10}%.`);
  }
  if (latestHr && latestHr.value !== undefined) {
    vitalSentences.push(`Your latest heartbeat check-in was ${Math.round(latestHr.value)} beats a minute.`);
  }
  if (vitalSentences.length > 0) lines.push(vitalSentences.join(" "));

  if (todaySteps > 0) {
    titleParts.push(`${todaySteps.toLocaleString("en-US")} steps`);
    lines.push(
      `Today so far, you have taken ${todaySteps.toLocaleString("en-US")} steps${todayActive > 0 ? ` and moved actively for ${speakMinutes(todayActive)}` : ""}.`,
    );
  } else if (yesterdaySteps > 0) {
    lines.push(
      `Yesterday, you took ${yesterdaySteps.toLocaleString("en-US")} steps${yesterdayActive > 0 ? ` and moved actively for ${speakMinutes(yesterdayActive)}` : ""}.`,
    );
  }

  if (recentWorkouts.length > 0) {
    const wList = recentWorkouts
      .map((w) => `${w.label.replace(/^Exercise\s*\((.+)\)$/i, "$1")} for ${speakMinutes(w.value ?? 0)}`)
      .join(", and ");
    lines.push(`Recent workouts: You did ${wList}.`);
  }

  lines.push(`Updated: ${now.toISOString().slice(0, 16).replace("T", " ")} UTC (wearable summary only; private, non-shared)`);

  return {
    profile,
    dateYmd,
    nextDateYmd,
    eventId: briefEventId(profile, dateYmd),
    summary: titleParts.length > 0 ? `${headerTag}: ${titleParts.join(" · ")}` : `${headerTag} (${dateYmd})`,
    description: lines.join("\n"),
  };
}

export interface UpsertCalendarBriefOptions {
  getAccessToken: () => Promise<string>;
  calendarId?: string;
  brief: DailyHealthBrief;
  fetchImpl?: FetchLike;
}

export interface CalendarEventBody {
  id?: string;
  summary: string;
  description: string;
  start: { date: string };
  end: { date: string };
  visibility: "private";
  transparency: "transparent";
  attendees: [];
  guestsCanInviteOthers: false;
  guestsCanModify: false;
  guestsCanSeeOtherGuests: false;
  reminders: { useDefault: false; overrides: [] };
}

export function buildCalendarEventPayload(brief: DailyHealthBrief, includeId: boolean): CalendarEventBody {
  return {
    ...(includeId ? { id: brief.eventId } : {}),
    summary: brief.summary,
    description: brief.description,
    start: { date: brief.dateYmd },
    end: { date: brief.nextDateYmd },
    visibility: "private",
    transparency: "transparent",
    attendees: [],
    guestsCanInviteOthers: false,
    guestsCanModify: false,
    guestsCanSeeOtherGuests: false,
    reminders: { useDefault: false, overrides: [] },
  };
}

/**
 * Upsert a private, non-shared all-day Health Brief event in Google Calendar.
 * Tries `PUT .../events/{eventId}` first; if 404, creates via `POST .../events` with deterministic `id`.
 */
export async function upsertCalendarBriefEvent(opts: UpsertCalendarBriefOptions): Promise<{ action: "created" | "updated"; eventId: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const calendarId = encodeURIComponent(opts.calendarId ?? "primary");
  const token = await opts.getAccessToken();
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  const putUrl = `${GOOGLE_CALENDAR_API_BASE}/calendars/${calendarId}/events/${encodeURIComponent(opts.brief.eventId)}`;
  const putRes = await fetchImpl(putUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify(buildCalendarEventPayload(opts.brief, false)),
  });
  if (putRes.ok) return { action: "updated", eventId: opts.brief.eventId };

  if (putRes.status === 404) {
    const postUrl = `${GOOGLE_CALENDAR_API_BASE}/calendars/${calendarId}/events`;
    const postRes = await fetchImpl(postUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(buildCalendarEventPayload(opts.brief, true)),
    });
    if (postRes.ok) return { action: "created", eventId: opts.brief.eventId };
    throw new Error(`Google Calendar create event failed (HTTP ${postRes.status})`);
  }

  throw new Error(`Google Calendar update event failed (HTTP ${putRes.status})`);
}
