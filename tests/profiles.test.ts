import Database from "better-sqlite3";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { emptyRecords, type Vital } from "../src/adapters/types.js";
import { ReauthRequiredError } from "../src/auth/flows.js";
import {
  EncryptedFileTokenStore,
  MemoryTokenStore,
  parseTokenKey,
  providerTokenKey,
} from "../src/auth/token-store.js";
import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";
import { startHttp } from "../src/mcp/server.js";
import { runTool, type ToolContext } from "../src/mcp/tools.js";
import {
  DEFAULT_PROFILE_ID,
  defaultLabelForProfile,
  mergeProfiles,
  normalizeProfileId,
  parseConfiguredProfiles,
} from "../src/profiles.js";
import { sealToString } from "../src/security/aes-gcm.js";
import { resolveVaultKey } from "../src/security/vault-key.js";
import { HealthCache } from "../src/storage/db.js";
import { buildAdapters, syncAll, syncGoogleLive } from "../src/sync/sync.js";
import { TEST_NOW } from "./helpers.js";
import { TEST_KEY } from "./seed.js";

function makeVital(id: string, type: Vital["type"], value: number, unit: string, effectiveDate: string): Vital {
  return {
    id,
    type,
    label: type === "heart-rate" ? "Heart rate" : "Steps",
    value,
    unit,
    effectiveDate,
    codes: [],
    attribution: {
      source: "google-health",
      sourceRef: `users/me/dataTypes/${type}/${id}`,
      fetchedAt: TEST_NOW.toISOString(),
    },
  };
}

describe("profile helpers & token keys", () => {
  it("normalizes default/primary aliases and validates secondary ids", () => {
    expect(normalizeProfileId(undefined)).toBe(DEFAULT_PROFILE_ID);
    expect(normalizeProfileId("")).toBe(DEFAULT_PROFILE_ID);
    expect(normalizeProfileId("Primary")).toBe(DEFAULT_PROFILE_ID);
    expect(normalizeProfileId("  Dahlia ")).toBe("dahlia");
    expect(defaultLabelForProfile("dahlia")).toBe("Dahlia");
    expect(defaultLabelForProfile("family-member")).toBe("Family Member");
    expect(() => normalizeProfileId("../evil")).toThrow(/Invalid profile id/);
    expect(() => normalizeProfileId("has space")).toThrow(/Invalid profile id/);
  });

  it("parses CHARTBRIDGE_PROFILES and preserves Primary first", () => {
    const parsed = parseConfiguredProfiles("dahlia:Dahlia");
    expect(parsed).toEqual([
      { id: "default", label: "Primary", isDefault: true },
      { id: "dahlia", label: "Dahlia", isDefault: false },
    ]);

    const merged = mergeProfiles(parsed, ["default", "dahlia", "alex"]);
    expect(merged.map((p) => p.id)).toEqual(["default", "dahlia", "alex"]);
    expect(merged[2]?.label).toBe("Alex");
  });

  it("keeps primary token keys legacy-bare and scopes secondary keys", () => {
    expect(providerTokenKey("google-health")).toBe("google-health");
    expect(providerTokenKey("google-health", "default")).toBe("google-health");
    expect(providerTokenKey("google-health", "dahlia")).toBe("google-health:dahlia");
    expect(parseTokenKey("google-health")).toEqual({ provider: "google-health", profile: "default" });
    expect(parseTokenKey("google-health:dahlia")).toEqual({ provider: "google-health", profile: "dahlia" });

    expect(new ReauthRequiredError("google-health").message).toContain("chartbridge-mcp auth google");
    expect(new ReauthRequiredError("google-health").message).not.toContain("--profile");
    expect(new ReauthRequiredError("google-health:dahlia").message).toContain("chartbridge-mcp auth google --profile dahlia");
  });

  it("stores primary and secondary profile tokens independently and blocks cross-profile swap", async () => {
    const dir = mkdtempSync(join(tmpdir(), "chartbridge-prof-tok-"));
    try {
      const store = new EncryptedFileTokenStore(dir, resolveVaultKey(dir));
      const base = {
        accessToken: "tok-primary",
        refreshToken: "ref-primary",
        tokenType: "Bearer",
        expiresAt: 2_000_000_000_000,
        grantedScopes: ["https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly"],
        obtainedAt: 1_700_000_000_000,
        tokenEndpoint: "https://oauth2.googleapis.com/token",
      };
      await store.set("google-health", base);
      await store.set("google-health:dahlia", { ...base, accessToken: "tok-dahlia", refreshToken: "ref-dahlia" });

      expect((await store.get("google-health"))?.accessToken).toBe("tok-primary");
      expect((await store.get("google-health:dahlia"))?.accessToken).toBe("tok-dahlia");
      expect((await store.list()).sort()).toEqual(["google-health", "google-health:dahlia"]);

      // Tamper test: copy primary ciphertext into dahlia slot -> AAD mismatch must fail decryption.
      const vaultPath = join(dir, "tokens.enc");
      const file = JSON.parse(readFileSync(vaultPath, "utf8"));
      file.entries["google-health:dahlia"] = file.entries["google-health"];
      writeFileSync(vaultPath, JSON.stringify(file));
      await expect(store.get("google-health:dahlia")).rejects.toThrow(/decrypt/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("HealthCache v1 -> v2 migration & profile isolation", () => {
  it("migrates a legacy v1 encrypted SQLite cache without re-encrypting or losing primary data", () => {
    const dir = mkdtempSync(join(tmpdir(), "chartbridge-v1-"));
    try {
      const dbPath = join(dir, "cache.db");
      const rawDb = new Database(dbPath);
      rawDb.exec(`
        CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE records (
          id TEXT NOT NULL,
          source TEXT NOT NULL CHECK (source IN ('epic-fhir', 'google-health', 'pharmacy')),
          category TEXT NOT NULL CHECK (category IN ('patient', 'allergy', 'medication', 'condition', 'immunization', 'vital', 'note')),
          payload TEXT NOT NULL,
          encrypted INTEGER NOT NULL DEFAULT 1 CHECK (encrypted IN (0, 1)),
          fetched_at TEXT NOT NULL,
          expires_at INTEGER NOT NULL,
          PRIMARY KEY (source, category, id)
        );
        CREATE TABLE sync_state (
          source TEXT PRIMARY KEY,
          last_sync_at TEXT NOT NULL,
          granted_scopes TEXT NOT NULL DEFAULT '[]',
          warnings TEXT NOT NULL DEFAULT '[]'
        );
        INSERT INTO meta (key, value) VALUES ('schema_version', '1');
      `);
      const primaryVital = makeVital("legacy-hr-1", "heart-rate", 68, "beats/min", "2026-07-01T10:00:00.000Z");
      const sealed = sealToString(JSON.stringify(primaryVital), TEST_KEY, "google-health|vital|legacy-hr-1");
      rawDb
        .prepare("INSERT INTO records (id, source, category, payload, encrypted, fetched_at, expires_at) VALUES (?, ?, ?, ?, 1, ?, ?)")
        .run("legacy-hr-1", "google-health", "vital", sealed, TEST_NOW.toISOString(), TEST_NOW.getTime() + 86_400_000);
      rawDb
        .prepare("INSERT INTO sync_state (source, last_sync_at, granted_scopes, warnings) VALUES (?, ?, '[]', '[]')")
        .run("google-health", TEST_NOW.toISOString());
      rawDb.close();

      // Reopen with HealthCache (triggers v1 -> v2 migration)
      const cache = new HealthCache({ path: dbPath, key: TEST_KEY, now: () => TEST_NOW.getTime() });
      expect(cache.getAll().vitals.map((v) => v.value)).toEqual([68]);
      expect(cache.syncStates().map((s) => s.source)).toEqual(["google-health"]);

      // Store secondary profile ("dahlia") data with the SAME record id — must stay completely isolated
      const dahliaVital = makeVital("legacy-hr-1", "heart-rate", 79, "beats/min", "2026-07-01T11:00:00.000Z");
      cache.replaceSource(
        {
          source: "google-health",
          profile: "dahlia",
          records: { ...emptyRecords(), vitals: [dahliaVital] },
          grantedScopes: [],
          warnings: [],
        },
        "dahlia",
      );

      expect(cache.getAll().vitals.map((v) => v.value)).toEqual([68]);
      expect(cache.getAll("dahlia").vitals.map((v) => v.value)).toEqual([79]);
      expect(cache.listProfiles()).toEqual(["dahlia", "default"]);

      // Clearing dahlia leaves primary untouched
      cache.clear("google-health", "dahlia");
      expect(cache.getAll("dahlia").vitals).toEqual([]);
      expect(cache.getAll().vitals.map((v) => v.value)).toEqual([68]);
      cache.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("multi-profile sync, MCP tools, and HTTP API", () => {
  it("syncs, queries MCP tools, and serves HTTP endpoints cleanly per profile", async () => {
    const cache = new HealthCache({ path: ":memory:", key: TEST_KEY, now: () => TEST_NOW.getTime() });
    const store = new MemoryTokenStore();
    const log = createLogger("error");
    const cfg = loadConfig({
      GOOGLE_CLIENT_ID: "test-client",
      CHARTBRIDGE_PROFILES: "dahlia:Dahlia",
    });

    await store.set("google-health", {
      accessToken: "primary-access",
      tokenType: "Bearer",
      expiresAt: Date.now() + 3_600_000,
      grantedScopes: ["https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly"],
      obtainedAt: Date.now(),
      tokenEndpoint: "https://oauth2.googleapis.com/token",
    });
    await store.set("google-health:dahlia", {
      accessToken: "dahlia-access",
      tokenType: "Bearer",
      expiresAt: Date.now() + 3_600_000,
      grantedScopes: ["https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly"],
      obtainedAt: Date.now(),
      tokenEndpoint: "https://oauth2.googleapis.com/token",
    });

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? "";
      const bpm = auth.includes("dahlia-access") ? 84 : 62;
      if (url.includes("heart-rate") && url.includes("dataPoints")) {
        return new Response(
          JSON.stringify({
            dataPoints: [
              {
                name: `users/me/dataTypes/heart-rate/dataPoints/hr-${bpm}`,
                heartRate: { beatsPerMinute: bpm, sampleTime: { physicalTime: "2026-07-01T11:30:00.000Z" } },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ dataPoints: [], rollupDataPoints: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const adapters = await buildAdapters(cfg, store, mockFetch);
    expect(adapters.map((a) => `${a.source}:${a.profile}`)).toEqual(["google-health:default", "google-health:dahlia"]);
    const summaries = await syncAll(adapters, cache, log);
    expect(summaries.every((s) => s.ok)).toBe(true);

    // Also test incremental live sync scoped to dahlia
    const liveSummary = await syncGoogleLive(cfg, store, cache, log, mockFetch, "dahlia");
    expect(liveSummary?.ok).toBe(true);
    expect(liveSummary?.profile).toBe("dahlia");

    const ctx: ToolContext = { reader: cache, profiles: cfg.profiles, now: () => TEST_NOW };

    const profilesRes = runTool("list_profiles", ctx, {}) as { profiles: Array<{ id: string; label: string }> };
    expect(profilesRes.profiles.map((p) => `${p.id}:${p.label}`)).toEqual(["default:Primary", "dahlia:Dahlia"]);

    const primaryLive = runTool("get_live_vitals", ctx, {}) as { profile: string; latestHeartRate: { value: number } | null };
    const dahliaLive = runTool("get_live_vitals", ctx, { profile: "dahlia" }) as { profile: string; latestHeartRate: { value: number } | null };
    expect(primaryLive.profile).toBe("default");
    expect(primaryLive.latestHeartRate?.value).toBe(62);
    expect(dahliaLive.profile).toBe("dahlia");
    expect(dahliaLive.latestHeartRate?.value).toBe(84);

    // Verify HTTP API routes with ?profile=
    const server = await startHttp(ctx, log, { host: "127.0.0.1", port: 0 });
    try {
      const port = (server.address() as { port: number }).port;
      const base = `http://127.0.0.1:${port}`;

      const pResp = await fetch(`${base}/api/profiles`);
      expect(pResp.status).toBe(200);
      const pJson = (await pResp.json()) as { profiles: Array<{ id: string; label: string }> };
      expect(pJson.profiles.map((p) => p.id)).toEqual(["default", "dahlia"]);

      const dLive = (await (await fetch(`${base}/api/live?profile=dahlia`)).json()) as {
        profile: string;
        latestHeartRate: { value: number } | null;
      };
      expect(dLive.profile).toBe("dahlia");
      expect(dLive.latestHeartRate?.value).toBe(84);

      const pLive = (await (await fetch(`${base}/api/live`)).json()) as {
        profile: string;
        latestHeartRate: { value: number } | null;
      };
      expect(pLive.profile).toBe("default");
      expect(pLive.latestHeartRate?.value).toBe(62);

      const bad = await fetch(`${base}/api/live?profile=../bad`);
      expect(bad.status).toBe(400);
    } finally {
      server.close();
      cache.close();
    }
  });

  it("retains encrypted history indefinitely when ttlHours is 0 and merges Google Health syncs", async () => {
    let nowMs = Date.parse("2025-12-01T12:00:00.000Z");
    const cache = new HealthCache({ path: ":memory:", key: TEST_KEY, ttlHours: 0, now: () => nowMs });
    const log = createLogger("error");
    const oldVital = makeVital("old-hr-2025", "heart-rate", 64, "beats/min", "2025-12-01T10:00:00.000Z");
    const newVital = makeVital("new-hr-2026", "heart-rate", 71, "beats/min", "2026-12-27T10:00:00.000Z");

    cache.mergeSource(
      { source: "google-health", profile: "default", records: { ...emptyRecords(), vitals: [oldVital] }, grantedScopes: [], warnings: [] },
      "default",
    );

    // Advance clock > 1 year and run a fresh syncAll — old data must survive and remain queryable.
    nowMs = Date.parse("2026-12-27T12:00:00.000Z");
    await syncAll(
      [
        {
          source: "google-health",
          profile: "default",
          fetchAll: async () => ({
            source: "google-health",
            profile: "default",
            records: { ...emptyRecords(), vitals: [newVital] },
            grantedScopes: [],
            warnings: [],
          }),
        },
      ],
      cache,
      log,
      { retainGoogleHistory: true },
    );

    expect(cache.prune()).toBe(0);
    expect(cache.getAll().vitals.map((v) => v.id).sort()).toEqual(["new-hr-2026", "old-hr-2025"]);

    const ctx: ToolContext = { reader: cache, now: () => new Date(nowMs) };
    const overview = runTool("get_google_health_overview", ctx, { days: 400 }) as { totalDataPoints: number };
    expect(overview.totalDataPoints).toBe(2);
    cache.close();
  });
});
