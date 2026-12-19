import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HealthCache } from "../src/storage/db.js";
import { searchRecords, tokenize } from "../src/storage/search.js";
import { emptyRecords } from "../src/adapters/types.js";
import { TEST_NOW } from "./helpers.js";
import { seededCache, TEST_KEY } from "./seed.js";

describe("HealthCache", () => {
  it("stores payloads encrypted at rest by default", async () => {
    const cache = await seededCache();
    const raw = cache.rawPayloads().join("\n");
    expect(raw).not.toContain("Lisinopril");
    expect(raw).not.toContain("Hypertension");
    expect(raw).not.toContain("SYNTHETIC TEST DATA");
    expect(cache.getAll().medications.map((m) => m.name)).toContain("Lisinopril 10 mg tablet");
    cache.close();
  });

  it("supports plaintext mode when explicitly disabled", async () => {
    const cache = await seededCache({ encrypt: false });
    expect(cache.rawPayloads().join("\n")).toContain("Lisinopril");
    cache.close();
  });

  it("requires a key when encryption is on", () => {
    expect(() => new HealthCache({ path: ":memory:", encrypt: true })).toThrow(/key/);
  });

  it("prunes rows after TTL expiry", async () => {
    let now = TEST_NOW.getTime();
    const cache = await seededCache({ ttlHours: 1, now: () => now });
    expect(cache.getAll().conditions.length).toBe(2);
    now += 2 * 3_600_000;
    expect(cache.getAll().conditions.length).toBe(0);
    cache.close();
  });

  it("atomically replaces a source and records sync state", async () => {
    const cache = await seededCache();
    expect(cache.syncStates().map((s) => s.source)).toEqual(["epic-fhir", "google-health"]);
    cache.replaceSource({ source: "epic-fhir", records: emptyRecords(), grantedScopes: [], warnings: ["w"] });
    const all = cache.getAll();
    expect(all.medications).toEqual([]);
    expect(all.vitals.every((v) => v.attribution.source === "google-health")).toBe(true);
    expect(cache.syncStates().find((s) => s.source === "epic-fhir")?.warnings).toEqual(["w"]);
    cache.clear();
    expect(cache.getAll().vitals).toEqual([]);
    cache.close();
  });

  it("creates the on-disk database with private permissions", () => {
    const dir = mkdtempSync(join(tmpdir(), "chartbridge-db-"));
    try {
      const path = join(dir, "data", "cache.db");
      const cache = new HealthCache({ path, key: TEST_KEY });
      cache.close();
      if (process.platform !== "win32") {
        expect(statSync(path).mode & 0o777).toBe(0o600);
        expect(statSync(join(dir, "data")).mode & 0o777).toBe(0o700);
      }
      expect(readFileSync(path).subarray(0, 15).toString()).toBe("SQLite format 3");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("local search", () => {
  it("tokenizes and ranks title matches above body matches", async () => {
    const cache = await seededCache();
    const hits = searchRecords(cache.getAll(), "lisinopril");
    expect(hits[0]?.category).toBe("medications");
    expect(hits.some((h) => h.category === "notes")).toBe(true); // note body mentions it
    expect(tokenize("Blood-Pressure, 122/78!")).toEqual(["blood-pressure", "122", "78"]);
    cache.close();
  });

  it("filters by category and handles empty queries", async () => {
    const cache = await seededCache();
    expect(searchRecords(cache.getAll(), "I10", { category: "conditions" })[0]?.title).toBe("Hypertension");
    expect(searchRecords(cache.getAll(), " ! ")).toEqual([]);
    cache.close();
  });
});
