import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  briefEventId,
  buildCalendarEventPayload,
  buildDailyHealthBrief,
  GOOGLE_CALENDAR_BRIEF_SCOPE,
  upsertCalendarBriefEvent,
} from "../src/calendar/brief.js";
import type { FetchLike } from "../src/auth/oauth.js";
import { loadConfig } from "../src/config.js";
import type { HealthCache } from "../src/storage/db.js";
import { TEST_NOW } from "./helpers.js";
import { seededCache } from "./seed.js";

describe("Google Calendar Daily Health Brief (CB-006 Option 2)", () => {
  let cache: HealthCache;

  beforeAll(async () => {
    cache = await seededCache();
  });

  afterAll(() => {
    cache.close();
  });

  it("is strictly opt-in by default in config", () => {
    const cfg = loadConfig({});
    expect(cfg.calendarBrief.enabled).toBe(false);
    expect(cfg.calendarBrief.calendarId).toBe("primary");
    expect(GOOGLE_CALENDAR_BRIEF_SCOPE).toBe("https://www.googleapis.com/auth/calendar.events");

    const enabled = loadConfig({
      CHARTBRIDGE_CALENDAR_BRIEF_ENABLED: "true",
      CHARTBRIDGE_CALENDAR_ID: "secondary-cal-id",
      CHARTBRIDGE_CALENDAR_TIMEZONE: "America/Los_Angeles",
    });
    expect(enabled.calendarBrief).toEqual({
      enabled: true,
      calendarId: "secondary-cal-id",
      timeZone: "America/Los_Angeles",
    });
  });

  it("generates deterministic Google Calendar base32hex event IDs ([a-v0-9] only)", () => {
    const id1 = briefEventId("default", "2026-12-30");
    const id2 = briefEventId("default", "2026-12-30");
    const idDahlia = briefEventId("dahlia", "2026-12-30");
    expect(id1).toBe(id2);
    expect(id1).not.toBe(idDahlia);
    expect(id1).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(idDahlia).toMatch(/^[a-v0-9]{5,1024}$/);
  });

  it("builds a compact wearable-only brief with zero Epic/clinical PHI", () => {
    const brief = buildDailyHealthBrief(cache, { profile: "default", now: TEST_NOW, timeZone: "UTC" });
    expect(brief.dateYmd).toBe("2026-12-15");
    expect(brief.nextDateYmd).toBe("2026-12-16");
    expect(brief.summary).toContain("ChartBridge Health Brief:");
    expect(brief.summary).toContain("Sleep");
    expect(brief.description).toContain("Sleep: You slept for");
    expect(brief.description).toContain("While resting quietly, your heart beat");
    expect(brief.description).toContain("wearable summary only; private, non-shared");

    // Must NEVER leak clinical/Epic medications, conditions, allergies, or notes into Google Calendar.
    const meds = cache.list("medication", "epic-fhir", "default");
    const conditions = cache.list("condition", "epic-fhir", "default");
    expect(meds.length).toBeGreaterThan(0);
    for (const m of meds) {
      expect(brief.summary).not.toContain(m.name);
      expect(brief.description).not.toContain(m.name);
    }
    for (const c of conditions) {
      expect(brief.description).not.toContain(c.display);
    }
  });

  it("enforces strict private, non-shared, transparent, silent Calendar event fields", () => {
    const brief = buildDailyHealthBrief(cache, { profile: "default", now: TEST_NOW, timeZone: "UTC" });
    const payload = buildCalendarEventPayload(brief, true);
    expect(payload.id).toBe(brief.eventId);
    expect(payload.visibility).toBe("private");
    expect(payload.transparency).toBe("transparent");
    expect(payload.attendees).toEqual([]);
    expect(payload.guestsCanInviteOthers).toBe(false);
    expect(payload.guestsCanModify).toBe(false);
    expect(payload.guestsCanSeeOtherGuests).toBe(false);
    expect(payload.reminders).toEqual({ useDefault: false, overrides: [] });
  });

  it("updates via PUT when event exists and creates via POST when PUT returns 404", async () => {
    const brief = buildDailyHealthBrief(cache, { profile: "default", now: TEST_NOW, timeZone: "UTC" });

    // Case 1: PUT succeeds -> updated
    const calls1: Array<{ method: string; url: string }> = [];
    const fetchUpdate: FetchLike = async (input, init) => {
      calls1.push({ method: String(init?.method ?? "GET"), url: String(input) });
      return new Response(JSON.stringify({ id: brief.eventId }), { status: 200 });
    };
    const r1 = await upsertCalendarBriefEvent({
      getAccessToken: async () => "fake-cal-token",
      calendarId: "primary",
      brief,
      fetchImpl: fetchUpdate,
    });
    expect(r1).toEqual({ action: "updated", eventId: brief.eventId });
    expect(calls1).toHaveLength(1);
    expect(calls1[0]!.method).toBe("PUT");
    expect(calls1[0]!.url).toContain(`/calendars/primary/events/${brief.eventId}`);

    // Case 2: PUT returns 404 -> POST creates with deterministic id
    const calls2: Array<{ method: string; url: string; body: string }> = [];
    const fetchCreate: FetchLike = async (input, init) => {
      calls2.push({ method: String(init?.method ?? "GET"), url: String(input), body: String(init?.body ?? "") });
      if (init?.method === "PUT") return new Response("not found", { status: 404 });
      return new Response(JSON.stringify({ id: brief.eventId }), { status: 200 });
    };
    const r2 = await upsertCalendarBriefEvent({
      getAccessToken: async () => "fake-cal-token",
      calendarId: "primary",
      brief,
      fetchImpl: fetchCreate,
    });
    expect(r2).toEqual({ action: "created", eventId: brief.eventId });
    expect(calls2.map((c) => c.method)).toEqual(["PUT", "POST"]);
    const posted = JSON.parse(calls2[1]!.body) as { id: string; visibility: string; attendees: unknown[] };
    expect(posted.id).toBe(brief.eventId);
    expect(posted.visibility).toBe("private");
    expect(posted.attendees).toEqual([]);
  });
});
