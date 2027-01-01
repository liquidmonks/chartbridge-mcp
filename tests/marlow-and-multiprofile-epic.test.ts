import type { Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EPIC_READ_SCOPES } from "../src/adapters/epic-fhir/scopes.js";
import { buildProfileDossier, buildQuickPrompts } from "../src/assistant/dossier.js";
import { runMarlowChat } from "../src/assistant/marlow.js";
import { EncryptedFileTokenStore, providerTokenKey } from "../src/auth/token-store.js";
import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";
import { startHttp } from "../src/mcp/server.js";
import { parseConfiguredProfiles } from "../src/profiles.js";
import { resolveVaultKey } from "../src/security/vault-key.js";
import { HealthCache } from "../src/storage/db.js";
import { buildAdapters, syncAll } from "../src/sync/sync.js";
import { epicRoutes, FHIR_BASE, mockFetch, TEST_NOW } from "./helpers.js";

const silent = createLogger("error", () => undefined);

describe("Multi-profile Epic / LiveWell sync (Joe + Dahlia + Ariane)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("syncs default, dahlia, and ariane Epic profiles independently without cross-profile leakage", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cb-mp-epic-"));
    dirs.push(dir);
    const key = resolveVaultKey(dir);
    const store = new EncryptedFileTokenStore(dir, key);
    const cache = new HealthCache({ path: join(dir, "cache.db"), key, encrypt: true, ttlHours: 0 });

    try {
      const obtainedAt = Date.now();
      const expiresAt = obtainedAt + 3600_000;
      await store.set(providerTokenKey("epic-fhir", "default"), {
        accessToken: "tok-joe",
        tokenType: "Bearer",
        obtainedAt,
        expiresAt,
        grantedScopes: [...EPIC_READ_SCOPES],
        patientId: "pat-joe",
      });
      await store.set(providerTokenKey("epic-fhir", "dahlia"), {
        accessToken: "tok-dahlia",
        tokenType: "Bearer",
        obtainedAt,
        expiresAt,
        grantedScopes: [...EPIC_READ_SCOPES],
        patientId: "pat-dahlia",
      });
      await store.set(providerTokenKey("epic-fhir", "ariane"), {
        accessToken: "tok-ariane",
        tokenType: "Bearer",
        obtainedAt,
        expiresAt,
        grantedScopes: [...EPIC_READ_SCOPES],
        patientId: "pat-ariane",
      });

      const makePatient = (id: string, name: string) => ({
        resourceType: "Patient",
        id,
        name: [{ text: name }],
        birthDate: "1990-01-01",
      });
      const makeMedBundle = (id: string, medName: string) => ({
        resourceType: "Bundle",
        type: "searchset",
        entry: [
          {
            resource: {
              resourceType: "MedicationRequest",
              id: `med-${id}`,
              status: "active",
              medicationCodeableConcept: { text: medName },
              authoredOn: "2026-11-01",
            },
          },
        ],
      });

      const { fetch } = mockFetch([
        (url) => (url.pathname.endsWith("/Patient/pat-joe") ? { json: makePatient("pat-joe", "Joe Synthetic") } : undefined),
        (url) => (url.pathname.endsWith("/Patient/pat-dahlia") ? { json: makePatient("pat-dahlia", "Dahlia Synthetic") } : undefined),
        (url) => (url.pathname.endsWith("/Patient/pat-ariane") ? { json: makePatient("pat-ariane", "Ariane Synthetic") } : undefined),
        (url) =>
          url.pathname.endsWith("/MedicationRequest") && url.searchParams.get("patient") === "pat-joe"
            ? { json: makeMedBundle("joe", "Joe Med 10mg") }
            : undefined,
        (url) =>
          url.pathname.endsWith("/MedicationRequest") && url.searchParams.get("patient") === "pat-dahlia"
            ? { json: makeMedBundle("dahlia", "Dahlia Med 5mg") }
            : undefined,
        (url) =>
          url.pathname.endsWith("/MedicationRequest") && url.searchParams.get("patient") === "pat-ariane"
            ? { json: makeMedBundle("ariane", "Ariane Med 25mcg") }
            : undefined,
        ...epicRoutes(),
      ]);

      const cfg = loadConfig({
        CHARTBRIDGE_DATA_DIR: dir,
        CHARTBRIDGE_PROFILES: "default:Joe,dahlia:Dahlia,ariane:Ariane",
        EPIC_FHIR_BASE_URL: FHIR_BASE,
        EPIC_CLIENT_ID: "synthetic-epic-68640",
      });

      const adapters = await buildAdapters(cfg, store, fetch);
      expect(adapters.map((a) => `${a.source}:${a.profile}`)).toEqual([
        "epic-fhir:default",
        "epic-fhir:ariane",
        "epic-fhir:dahlia",
      ]);

      const summaries = await syncAll(adapters, cache, silent);
      expect(summaries.every((s) => s.ok)).toBe(true);

      expect(cache.getAll("default").patient?.name).toBe("Joe Synthetic");
      expect(cache.getAll("default").medications.map((m) => m.name)).toEqual(["Joe Med 10mg"]);

      expect(cache.getAll("dahlia").patient?.name).toBe("Dahlia Synthetic");
      expect(cache.getAll("dahlia").medications.map((m) => m.name)).toEqual(["Dahlia Med 5mg"]);

      expect(cache.getAll("ariane").patient?.name).toBe("Ariane Synthetic");
      expect(cache.getAll("ariane").medications.map((m) => m.name)).toEqual(["Ariane Med 25mcg"]);

      // Ariane is LiveWell-only -> Marlow quick chips must NOT include sleep/exercise wearable prompts
      const ctx = { reader: cache, profiles: parseConfiguredProfiles("default:Joe,dahlia:Dahlia,ariane:Ariane"), now: () => TEST_NOW };
      const arianeDossier = buildProfileDossier(ctx, "ariane");
      expect(arianeDossier.sources.hasEpic).toBe(true);
      expect(arianeDossier.sources.hasGoogleHealth).toBe(false);
      const arianeChips = buildQuickPrompts(arianeDossier);
      expect(arianeChips.some((c) => /sleep|exercise/i.test(c.label))).toBe(false);
      expect(arianeChips.some((c) => /medication/i.test(c.label))).toBe(true);
    } finally {
      cache.close();
    }
  });
});

describe("Marlow floating health guide & zero-PHI /demo sandbox", () => {
  let server: Server | undefined;
  afterEach(async () => {
    if (server) {
      await new Promise((r) => server!.close(r));
      server = undefined;
    }
  });

  it("executes Gemini tool-calling across family profiles and preserves strict auth vs /demo isolation", async () => {
    const cache = new HealthCache({ path: ":memory:", encrypt: false, ttlHours: 0 });
    try {
      cache.replaceSource(
        {
          source: "epic-fhir",
          profile: "default",
          records: {
            patient: {
              id: "p-joe",
              name: "PrivateOwner SecretName",
              attribution: { source: "epic-fhir", sourceRef: "Patient/p-joe", fetchedAt: TEST_NOW.toISOString() },
            },
            allergies: [],
            medications: [
              {
                id: "m1",
                name: "Atorvastatin 20 mg",
                codes: [],
                status: "active",
                dose: "20 mg",
                attribution: { source: "epic-fhir", sourceRef: "MedicationRequest/m1", fetchedAt: TEST_NOW.toISOString() },
              },
            ],
            conditions: [],
            immunizations: [],
            vitals: [],
            notes: [],
          },
          grantedScopes: [],
          warnings: [],
        },
        "default",
      );
      cache.replaceSource(
        {
          source: "epic-fhir",
          profile: "ariane",
          records: {
            patient: {
              id: "p-ariane",
              name: "Ariane Family",
              attribution: { source: "epic-fhir", sourceRef: "Patient/p-ariane", fetchedAt: TEST_NOW.toISOString() },
            },
            allergies: [],
            medications: [
              {
                id: "m-ar",
                name: "Sumatriptan 50 mg",
                codes: [],
                status: "active",
                dose: "50 mg",
                attribution: { source: "epic-fhir", sourceRef: "MedicationRequest/m-ar", fetchedAt: TEST_NOW.toISOString() },
              },
            ],
            conditions: [],
            immunizations: [],
            vitals: [],
            notes: [],
          },
          grantedScopes: [],
          warnings: [],
        },
        "ariane",
      );

      const profiles = parseConfiguredProfiles("default:Joe,dahlia:Dahlia,ariane:Ariane");
      const ctx = { reader: cache, profiles, now: () => TEST_NOW };

      // Simulate Gemini 3.8 Flash calling get_profile_dossier({ profile: "Ariane" }) then answering
      let geminiTurn = 0;
      const fakeGeminiFetch = (async (_input: string | URL | Request, init?: RequestInit) => {
        geminiTurn++;
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { contents: Array<{ parts: Array<{ functionResponse?: { response: { result: { clinical?: { activeMedications?: Array<{ name: string }> } } } } }> }> };
        if (geminiTurn === 1) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    role: "model",
                    parts: [
                      {
                        functionCall: { name: "get_profile_dossier", args: { profile: "Ariane" } },
                        thoughtSignature: "sig-step-1",
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        const toolResult = parsed.contents[parsed.contents.length - 1]?.parts[0]?.functionResponse?.response.result;
        const med = toolResult?.clinical?.activeMedications?.[0]?.name ?? "unknown";
        return new Response(
          JSON.stringify({
            candidates: [{ content: { role: "model", parts: [{ text: `For **Ariane**, LiveWell shows active medication **${med}**.` }] } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }) as typeof fetch;

      const chatRes = await runMarlowChat(
        ctx,
        { geminiApiKey: "fake-key", openaiApiKey: undefined, model: "gemini-3.8-flash", timeZone: "America/Chicago" },
        { profile: "default", message: "What active medications does Ariane have?" },
        { fetchImpl: fakeGeminiFetch },
      );
      expect(chatRes.providerMode).toBe("gemini");
      expect(chatRes.model).toBe("gemini-3.8-flash");
      expect(chatRes.usedTools).toContain("get_profile_dossier");
      expect(chatRes.reply).toContain("Sumatriptan 50 mg");
      expect(chatRes.citations.some((c) => c.profileLabel === "Ariane")).toBe(true);

      // Acute symptom hard-stop safety check
      const urgent = await runMarlowChat(
        ctx,
        { geminiApiKey: "fake-key", openaiApiKey: undefined, model: "gemini-3.8-flash", timeZone: "America/Chicago" },
        { profile: "default", message: "I have crushing chest pain and trouble breathing right now" },
        { fetchImpl: fakeGeminiFetch },
      );
      expect(urgent.model).toBe("safety-guard");
      expect(urgent.reply).toContain("911");

      // HTTP auth & /demo sandbox zero-PHI isolation check
      const secret = "unit-test-secret-token";
      server = await startHttp(ctx, silent, {
        host: "127.0.0.1",
        port: 0,
        authToken: secret,
        assistant: { geminiApiKey: undefined, openaiApiKey: undefined, model: undefined, timeZone: "America/Chicago" },
      });
      const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

      // Real /api/assistant/* rejects unauthenticated callers
      expect((await fetch(`${base}/api/assistant/context`)).status).toBe(401);
      expect((await fetch(`${base}/api/assistant/chat`, { method: "POST", body: "{}" })).status).toBe(401);

      // Public /demo and /api/demo/* work and contain ZERO private data from the real cache
      const demoHtml = await (await fetch(`${base}/demo`)).text();
      expect(demoHtml).toContain("Ask Marlow");
      expect(demoHtml).toContain("/api/demo");
      expect(demoHtml).not.toContain("PrivateOwner");

      const demoRecordsText = await (await fetch(`${base}/api/demo/records`)).text();
      expect(demoRecordsText).toContain("Alex Synthetic Demo");
      expect(demoRecordsText).not.toContain("PrivateOwner");
      expect(demoRecordsText).not.toContain("Atorvastatin");

      const demoChat = await fetch(`${base}/api/demo/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "default", message: "Compare Alex's sleep and Maya's sleep." }),
      });
      expect(demoChat.status).toBe(200);
      const demoReply = (await demoChat.json()) as { reply: string; assistantName: string };
      expect(demoReply.assistantName).toBe("Marlow");
      expect(demoReply.reply).toContain("Alex (Demo)");
      expect(demoReply.reply).toContain("Maya (Demo)");
      expect(demoReply.reply).not.toContain("PrivateOwner");

      // "Active medications" prompt must NOT leak Exercise & Cardio via the word "active"
      const medsChat = await fetch(`${base}/api/demo/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile: "default",
          message: "List my active medications with doses and note any recent medication changes.",
        }),
      });
      const medsReply = (await medsChat.json()) as { reply: string };
      expect(medsReply.reply).toContain("Lisinopril 10 mg tablet (Synthetic)");
      expect(medsReply.reply).toContain("Once daily");
      expect(medsReply.reply).not.toContain("Exercise & Cardio");

      // Claire's clinical history prompt must include both Conditions & Allergies and Recent Doctor Visits
      const claireChat = await fetch(`${base}/api/demo/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile: "claire",
          message: "Give me a clear summary of Claire (Demo)'s active conditions, allergies, clinical vitals, and recent doctor visits.",
        }),
      });
      const claireReply = (await claireChat.json()) as { reply: string };
      expect(claireReply.reply).toContain("Conditions & Allergies (Claire (Demo))");
      expect(claireReply.reply).toContain("Sulfonamides (Synthetic Demo)");
      expect(claireReply.reply).toContain("Hypothyroidism, stable on replacement");
      expect(claireReply.reply).toContain("Recent Doctor Visits (Claire (Demo)");

      // Gizmo follow-up checks: zero CLI commands in browser UI or /privacy, 980px docked shift, WCAG AA tokens, friendly errors
      expect(demoHtml).not.toContain("chartbridge-mcp auth");
      expect(demoHtml).toContain("@media (min-width: 980px)");
      expect(demoHtml).toContain("--coral: #b92b2b");
      expect(demoHtml).toContain("--subtle: #59524b");
      expect(demoHtml).toContain("--sage-fill: #1b6b50");

      const privacyHtml = await (await fetch(`${base}/privacy`)).text();
      expect(privacyHtml).not.toContain("chartbridge-mcp logout");
      expect(privacyHtml).toContain("fictional, in-memory synthetic data");

      const emptyChat = await fetch(`${base}/api/demo/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile: "default", message: "   " }),
      });
      expect(emptyChat.status).toBe(400);
      const emptyErr = (await emptyChat.json()) as { error: string };
      expect(emptyErr.error).toBe("Please enter a question for Marlow.");
      expect(emptyErr.error).not.toContain("[");

      // Legacy cached `"1 time(s) per d"` rows in SQLite normalize on read
      cache.replaceSource(
        {
          source: "epic-fhir",
          profile: "ariane",
          records: {
            patient: {
              id: "p-ariane",
              name: "Ariane Family",
              attribution: { source: "epic-fhir", sourceRef: "Patient/p-ariane", fetchedAt: TEST_NOW.toISOString() },
            },
            allergies: [],
            medications: [
              {
                id: "m-legacy",
                name: "Legacy Cached Med 10 mg",
                codes: [],
                status: "active",
                dose: "10 mg",
                frequency: "1 time(s) per d",
                attribution: { source: "epic-fhir", sourceRef: "MedicationRequest/m-legacy", fetchedAt: TEST_NOW.toISOString() },
              },
            ],
            conditions: [],
            immunizations: [],
            vitals: [],
            notes: [],
          },
          grantedScopes: [],
          warnings: [],
        },
        "ariane",
      );
      expect(cache.getAll("ariane").medications[0]?.frequency).toBe("Once daily");
    } finally {
      cache.close();
    }
  });
});
