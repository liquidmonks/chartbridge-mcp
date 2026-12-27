import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/server.js";
import { runTool, TOOL_NAMES, type handlers, type ToolContext } from "../src/mcp/tools.js";
import type { HealthCache } from "../src/storage/db.js";
import { TEST_NOW } from "./helpers.js";
import { seededCache } from "./seed.js";

let cache: HealthCache;
let ctx: ToolContext;

beforeAll(async () => {
  cache = await seededCache();
  ctx = { reader: cache, now: () => TEST_NOW };
});
afterAll(() => cache.close());

type Env = { count: number; items: Array<Record<string, unknown>>; lastSync: unknown[] };
const call = (name: (typeof TOOL_NAMES)[number], args: unknown = {}) => runTool(name, ctx, args) as Env;
type Summary = ReturnType<typeof handlers.get_patient_summary>;

describe("tool handlers (synthetic data)", () => {
  it("exposes all eleven read-only tools", () => {
    expect([...TOOL_NAMES].sort()).toEqual(
      [
        "get_google_health_overview",
        "get_live_vitals",
        "get_patient_summary",
        "get_visit_notes",
        "list_conditions",
        "list_immunizations",
        "list_medications",
        "list_profiles",
        "list_recent_vitals",
        "query_vitals_range",
        "search_health_records",
      ].sort(),
    );
  });

  it("get_patient_summary returns demographics, allergies, counts and sync times", () => {
    const s = runTool("get_patient_summary", ctx, {}) as Summary;
    expect(s.demographics?.name).toBe("Alex Synthetic Fixture");
    expect(s.allergies[0]?.substance).toBe("Penicillin");
    expect(s.counts).toMatchObject({ activeConditions: 1, activeMedications: 1, immunizations: 2 });
    expect(s.lastSync).toHaveLength(2);
    expect(s.notice).toMatch(/not a medical device/);

    const googleOnly = runTool("get_patient_summary", ctx, { includeSources: ["google-health"] }) as Summary;
    expect(googleOnly.demographics).toBeNull();
    expect(googleOnly.counts.activeMedications).toBe(0);
  });

  it("get_google_health_overview aggregates daily totals and averages for Google Health metrics", () => {
    const overview = runTool("get_google_health_overview", ctx, { days: 30 }) as ReturnType<
      typeof handlers.get_google_health_overview
    >;
    expect(overview.windowDays).toBe(30);
    expect(overview.totalDataPoints).toBeGreaterThanOrEqual(9);
    const byType = new Map(overview.metrics.map((m) => [m.type, m]));
    expect(byType.get("steps")?.latestValue).toBe(8421);
    expect(byType.get("active-minutes")?.latestValue).toBe(42);
    expect(byType.get("calories")?.latestValue).toBe(2180);
    expect(byType.get("floors")?.latestValue).toBe(9);
    expect(overview.notice).toMatch(/not a medical device/);
  });

  it("list_medications filters by status", () => {
    expect(call("list_medications").items.map((m) => m.name)).toEqual(["Lisinopril 10 mg tablet"]);
    expect(call("list_medications", { status: "stopped" }).items.map((m) => m.name)).toEqual(["Amoxicillin 500 mg capsule"]);
    expect(call("list_medications", { status: "all" }).count).toBe(2);
    expect(call("list_medications").items[0]!.fhirReference).toBe("MedicationRequest/syn-med-1");
  });

  it("list_conditions returns ICD-10/SNOMED codes and filters by clinical status", () => {
    const active = call("list_conditions", { clinicalStatus: "active" });
    expect(active.count).toBe(1);
    expect(active.items[0]).toMatchObject({ display: "Hypertension", icd10: ["I10"], snomed: ["38341003"] });
    expect(call("list_conditions").count).toBe(2);
  });

  it("list_immunizations supports sinceDate", () => {
    expect(call("list_immunizations").count).toBe(2);
    const recent = call("list_immunizations", { sinceDate: "2026-01-01" });
    expect(recent.items.map((i) => i.cvxCode)).toEqual(["158"]);
    expect(recent.items[0]!.lotNumber).toBe("SYN-LOT-0001");
  });

  it("list_recent_vitals merges Epic and Google sources within the window", () => {
    const all = call("list_recent_vitals", { days: 30 });
    const sources = new Set(all.items.map((v) => (v.attribution as { source: string }).source));
    expect(sources).toEqual(new Set(["epic-fhir", "google-health"]));
    // The June weight observation is outside the 30-day window.
    expect(
      all.items.some((v) => v.type === "weight" && (v.attribution as { source: string }).source === "epic-fhir"),
    ).toBe(false);
    const bp = call("list_recent_vitals", { type: "blood-pressure" });
    expect(bp.items[0]!.components).toHaveLength(2);
    expect(call("list_recent_vitals", { type: "weight", days: 365 }).count).toBe(2);
  });

  it("get_visit_notes lists newest first and fetches by id", () => {
    const list = call("get_visit_notes", { limit: 1 });
    expect(list.items[0]!.id).toBe("syn-doc-1");
    const one = call("get_visit_notes", { documentId: "syn-doc-2" });
    expect(one.items[0]!.text).not.toContain("<");
    expect(() => call("get_visit_notes", { documentId: "missing-doc" })).toThrow(/No cached visit note/);
  });

  it("search_health_records ranks matches across categories", () => {
    const res = call("search_health_records", { query: "hypertension" });
    expect(res.items[0]).toMatchObject({ category: "conditions", title: "Hypertension" });
    expect(call("search_health_records", { query: "influenza", category: "immunizations" }).count).toBe(1);
  });

  it("rejects invalid or unexpected arguments", () => {
    expect(() => call("list_medications", { status: "deleted" })).toThrow(/Invalid arguments/);
    expect(() => call("list_recent_vitals", { days: 9999 })).toThrow(/Invalid arguments/);
    expect(() => call("list_immunizations", { sinceDate: "yesterday" })).toThrow(/Invalid arguments/);
    expect(() => call("search_health_records", {})).toThrow(/Invalid arguments/);
    expect(() => call("list_conditions", { unknownField: 1 })).toThrow(/Invalid arguments/);
  });
});

describe("MCP server (in-memory client)", () => {
  it("lists all tools with read-only annotations, exposes chart prompts, and serves structured results", async () => {
    const server = createMcpServer(ctx);
    const client = new Client({ name: "chartbridge-test-client", version: "0.0.0" });
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverT), client.connect(clientT)]);

    const { tools } = await client.listTools();
    expect(tools).toHaveLength(11);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.destructiveHint).toBe(false);
      expect(t.name).not.toMatch(/create|update|delete|write|send/);
    }

    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual([
      "explain_medications_and_conditions",
      "prepare_doctor_visit",
      "review_google_health_trends",
      "summarize_chart",
    ]);

    const res = await client.callTool({ name: "list_conditions", arguments: { clinicalStatus: "active" } });
    expect(res.isError).toBeFalsy();
    expect((res.structuredContent as Env).count).toBe(1);

    const bad = await client.callTool({ name: "get_visit_notes", arguments: { documentId: "nope" } });
    expect(bad.isError).toBe(true);

    await client.close();
    await server.close();
  });
});
