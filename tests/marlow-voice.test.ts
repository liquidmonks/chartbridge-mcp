import type { Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildProfileDossier } from "../src/assistant/dossier.js";
import { buildVoiceSystemInstruction } from "../src/assistant/marlow.js";
import { AccessControlManager } from "../src/auth/access-control.js";
import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";
import { startHttp } from "../src/mcp/server.js";
import { parseConfiguredProfiles } from "../src/profiles.js";
import { resolveVaultKey } from "../src/security/vault-key.js";
import { HealthCache } from "../src/storage/db.js";
import { TEST_NOW } from "./helpers.js";

const silent = createLogger("error", () => undefined);
const SAMPLE_OFFER_SDP = "v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
const SAMPLE_ANSWER_SDP = "v=0\r\no=- 9988776655 2 IN IP4 142.250.190.46\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";

describe("Marlow Gemini Live Voice (WebRTC v1beta/interactions + scoped household tools)", () => {
  const dirs: string[] = [];
  const servers: Server[] = [];

  afterEach(async () => {
    while (servers.length) {
      const s = servers.pop()!;
      await new Promise<void>((r) => s.close(() => r()));
    }
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("loads default Gemini Live model (gemini-live-1) and warm male voice (Puck) in config", () => {
    const cfg = loadConfig({
      GEMINI_API_KEY: "test-gemini-secret-key",
    });
    expect(cfg.assistant.liveModel).toBe("gemini-live-1");
    expect(cfg.assistant.voice).toBe("Puck");

    const customCfg = loadConfig({
      GEMINI_API_KEY: "test-gemini-secret-key",
      CHARTBRIDGE_ASSISTANT_LIVE_MODEL: "gemini-live-duplex-1",
      CHARTBRIDGE_ASSISTANT_VOICE: "Charon",
    });
    expect(customCfg.assistant.liveModel).toBe("gemini-live-duplex-1");
    expect(customCfg.assistant.voice).toBe("Charon");
  });

  it("builds a spoken two-way conversational doctor prompt with proactive follow-up questions and US English units", () => {
    const dir = mkdtempSync(join(tmpdir(), "cb-voice-prompt-"));
    dirs.push(dir);
    const key = resolveVaultKey(dir);
    const cache = new HealthCache({ path: join(dir, "cache.db"), key, encrypt: true, ttlHours: 0 });
    const attr = (ref: string) => ({
      source: "epic-fhir" as const,
      sourceRef: ref,
      fetchedAt: TEST_NOW.toISOString(),
    });
    try {
      cache.replaceSource(
        {
          source: "epic-fhir",
          profile: "default",
          grantedScopes: [],
          warnings: [],
          records: {
            patient: { id: "pat-joe", name: "Joe", birthDate: "1980-01-01", attribution: attr("Patient/pat-joe") },
            conditions: [],
            medications: [
              { id: "m1", name: "Vitamin D3", codes: [], status: "active", attribution: attr("MedicationRequest/m1") },
            ],
            allergies: [],
            immunizations: [],
            vitals: [],
            notes: [],
          },
        },
        "default",
      );
      const profiles = parseConfiguredProfiles("default:Joe,dahlia:Dahlia,ariane:Ariane");
      const ctx = { reader: cache, profiles, now: () => new Date(TEST_NOW) };
      const dossier = buildProfileDossier(ctx, "default", { timeZone: "America/Chicago" });
      const prompt = buildVoiceSystemInstruction(
        dossier,
        [
          { id: "default", label: "Joe", hasEpic: true, hasGoogleHealth: true, activeMeds: 1, visits: 0, sleepNights30d: 14 },
          { id: "dahlia", label: "Dahlia", hasEpic: true, hasGoogleHealth: false, activeMeds: 2, visits: 3, sleepNights30d: 0 },
        ],
        { activeTab: "google", days: 30 },
        [{ role: "user", content: "How did I sleep this week?" }],
      );

      expect(prompt).toContain("two-way voice conversation");
      expect(prompt).toContain("ASK THOUGHTFUL QUESTIONS BACK");
      expect(prompt).toContain("100% US ENGLISH UNITS ONLY");
      expect(prompt).toContain("How did I sleep this week?");
      expect(prompt).toContain("Dahlia");
    } finally {
      cache.close();
    }
  });

  it("negotiates WebRTC live voice sessions server-side without leaking GEMINI_API_KEY, enforces /demo + profile scopes, and executes voice tools", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cb-voice-http-"));
    dirs.push(dir);
    const key = resolveVaultKey(dir);
    const cache = new HealthCache({ path: join(dir, "cache.db"), key, encrypt: true, ttlHours: 0 });
    const attr = (ref: string) => ({
      source: "epic-fhir" as const,
      sourceRef: ref,
      fetchedAt: TEST_NOW.toISOString(),
    });

    cache.replaceSource(
      {
        source: "epic-fhir",
        profile: "default",
        grantedScopes: [],
        warnings: [],
        records: {
          patient: { id: "pat-joe", name: "Joe", birthDate: "1980-01-01", attribution: attr("Patient/pat-joe") },
          conditions: [
            {
              id: "c-joe",
              display: "Seasonal allergies",
              codes: [],
              clinicalStatus: "active",
              attribution: attr("Condition/c-joe"),
            },
          ],
          medications: [
            {
              id: "m-joe",
              name: "Joe Daily Med",
              codes: [],
              status: "active",
              attribution: attr("MedicationRequest/m-joe"),
            },
          ],
          allergies: [],
          immunizations: [],
          vitals: [],
          notes: [],
        },
      },
      "default",
    );
    cache.replaceSource(
      {
        source: "epic-fhir",
        profile: "dahlia",
        grantedScopes: [],
        warnings: [],
        records: {
          patient: { id: "pat-dahlia", name: "Dahlia", birthDate: "2015-05-01", attribution: attr("Patient/pat-dahlia") },
          conditions: [],
          medications: [
            {
              id: "m-dahlia",
              name: "Dahlia Inhaler",
              codes: [],
              status: "active",
              attribution: attr("MedicationRequest/m-dahlia"),
            },
          ],
          allergies: [],
          immunizations: [],
          vitals: [],
          notes: [],
        },
      },
      "dahlia",
    );

    const acm = new AccessControlManager({
      dataDir: dir,
      vaultKey: key,
      bootstrapMasterAccount: { username: "joe_master", password: "MasterPassword123!" },
    });
    acm.upsertPasswordAccount({
      username: "dahlia_viewer",
      password: "DahliaPassword123!",
      allowedProfiles: ["dahlia"],
      label: "Dahlia Only",
    });

    const geminiCalls: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
    let interactionCounter = 0;
    const fakeAssistantFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headersObj: Record<string, string> = {};
      if (init?.headers && typeof init.headers === "object" && !Array.isArray(init.headers)) {
        for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
          headersObj[k.toLowerCase()] = String(v);
        }
      }
      const parsedBody = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      geminiCalls.push({ url, headers: headersObj, body: parsedBody });

      if (url === "https://generativelanguage.googleapis.com/v1beta/interactions") {
        interactionCounter++;
        return new Response(JSON.stringify({ id: `int_live_${interactionCounter}` }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("https://generativelanguage.googleapis.com/v1beta/interactions/") && url.endsWith(":webrtc")) {
        return new Response(JSON.stringify({ answer_sdp: SAMPLE_ANSWER_SDP }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: { message: "Unexpected URL" } }), { status: 404 });
    };

    const profiles = parseConfiguredProfiles("default:Joe,dahlia:Dahlia");
    const secretApiKey = "AIzaSySyntheticNeverExposeToBrowser999";
    const srv = await startHttp(
      { reader: cache, profiles, now: () => new Date(TEST_NOW) },
      silent,
      {
        host: "127.0.0.1",
        port: 0,
        authToken: "master-http-token-12345",
        accessControl: acm,
        assistant: {
          geminiApiKey: secretApiKey,
          openaiApiKey: undefined,
          model: "gemini-3.8-flash",
          liveModel: "gemini-live-1",
          voice: "Puck",
          timeZone: "America/Chicago",
        },
        assistantFetch: fakeAssistantFetch,
      },
    );
    servers.push(srv);
    const port = (srv.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}`;

    try {
      // 1. Dashboard HTML & CSP checks
      const dashRes = await fetch(`${base}/`, {
        headers: { Authorization: "Bearer master-http-token-12345" },
      });
      expect(dashRes.status).toBe(200);
      const csp = dashRes.headers.get("content-security-policy") ?? "";
      expect(csp).toContain("connect-src 'self'");
      expect(csp).toContain("media-src 'self' blob:");
      const html = await dashRes.text();
      expect(html).toContain('id="marlow-voice-bar"');
      expect(html).toContain('id="marlow-voice-btn"');
      expect(html).toContain('id="marlow-mute-btn"');
      expect(html).toContain('id="marlow-voice-audio"');
      expect(html).not.toContain(secretApiKey);

      // 2. Context advertises voiceEnabled=true on private session, false on public /demo
      const ctxRes = await fetch(`${base}/api/assistant/context`, {
        headers: { Authorization: "Bearer master-http-token-12345" },
      });
      const ctxJson = (await ctxRes.json()) as { voiceEnabled: boolean; voiceModel: string; voiceName: string };
      expect(ctxJson.voiceEnabled).toBe(true);
      expect(ctxJson.voiceModel).toBe("gemini-live-1");
      expect(ctxJson.voiceName).toBe("Puck");

      const demoCtxRes = await fetch(`${base}/api/demo/assistant/context`);
      const demoCtxJson = (await demoCtxRes.json()) as { voiceEnabled: boolean };
      expect(demoCtxJson.voiceEnabled).toBe(false);

      // 3. Public /demo voice session is blocked to protect API quota
      const demoVoiceRes = await fetch(`${base}/api/demo/assistant/voice/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offerSdp: SAMPLE_OFFER_SDP }),
      });
      expect(demoVoiceRes.status).toBe(403);

      // 4. Unauthenticated voice session is rejected with 401
      const unauthVoiceRes = await fetch(`${base}/api/assistant/voice/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offerSdp: SAMPLE_OFFER_SDP }),
      });
      expect(unauthVoiceRes.status).toBe(401);

      // 5. Master login creates a live WebRTC session and exchanges SDP without exposing GEMINI_API_KEY
      const voiceRes = await fetch(`${base}/api/assistant/voice/session`, {
        method: "POST",
        headers: {
          Authorization: "Bearer master-http-token-12345",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          profile: "default",
          offerSdp: SAMPLE_OFFER_SDP,
          voice: "Charon",
        }),
      });
      expect(voiceRes.status).toBe(200);
      const voiceText = await voiceRes.text();
      expect(voiceText).not.toContain(secretApiKey);
      const voiceData = JSON.parse(voiceText) as {
        interactionId: string;
        answerSdp: string;
        model: string;
        voice: string;
        profileId: string;
      };
      expect(voiceData.interactionId).toBe("int_live_1");
      expect(voiceData.answerSdp).toBe(SAMPLE_ANSWER_SDP);
      expect(voiceData.model).toBe("gemini-live-1");
      expect(voiceData.voice).toBe("Charon");
      expect(voiceData.profileId).toBe("default");

      expect(geminiCalls).toHaveLength(2);
      const createBody = geminiCalls[0]!.body as {
        model: string;
        store: boolean;
        tools: Array<{ type: string; name: string; parameters: { type: string } }>;
        generation_config: { thinking_level: string; speech_config: Array<{ voice: string; language: string }> };
      };
      expect(createBody.model).toBe("gemini-live-1");
      expect(createBody.store).toBe(false);
      expect(createBody.generation_config.thinking_level).toBe("minimal");
      expect(createBody.generation_config.speech_config).toEqual([{ voice: "Charon", language: "en-US" }]);
      expect(createBody.tools).toHaveLength(6);
      expect(createBody.tools[0]!.type).toBe("function");
      expect(createBody.tools[0]!.parameters.type).toBe("object");
      expect(geminiCalls[1]!.url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions/int_live_1:webrtc");
      expect(geminiCalls[1]!.body).toEqual({ offer_sdp: SAMPLE_OFFER_SDP });

      // 6. Owner reconnection works for same owner, but cross-user hijacking is rejected with 403
      const reconnectRes = await fetch(`${base}/api/assistant/voice/session`, {
        method: "POST",
        headers: {
          Authorization: "Bearer master-http-token-12345",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          interactionId: "int_live_1",
          offerSdp: SAMPLE_OFFER_SDP,
        }),
      });
      expect(reconnectRes.status).toBe(200);
      expect(geminiCalls).toHaveLength(3); // Only called :webrtc, no duplicate interaction creation

      // Sign in as profile-limitedahlia_viewer
      const loginDahlia = await fetch(`${base}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "dahlia_viewer", password: "DahliaPassword123!" }),
      });
      expect(loginDahlia.status).toBe(200);
      const dahliaCookie = (loginDahlia.headers.get("set-cookie") ?? "").split(";")[0]!;

      const hijackRes = await fetch(`${base}/api/assistant/voice/session`, {
        method: "POST",
        headers: {
          Cookie: dahliaCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          interactionId: "int_live_1",
          offerSdp: SAMPLE_OFFER_SDP,
        }),
      });
      expect(hijackRes.status).toBe(403);

      // 7. Voice tool calls: Master can query Dahlia; Dahlia-limited user can query Dahlia but NOT Joe
      const masterToolRes = await fetch(`${base}/api/assistant/voice/tool`, {
        method: "POST",
        headers: {
          Authorization: "Bearer master-http-token-12345",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          profile: "default",
          callId: "call_1",
          name: "list_medications",
          arguments: { profile: "dahlia", status: "active" },
        }),
      });
      expect(masterToolRes.status).toBe(200);
      const masterToolData = (await masterToolRes.json()) as {
        callId: string;
        isError: boolean;
        citation: { profileId: string; profileLabel: string };
      };
      expect(masterToolData.callId).toBe("call_1");
      expect(masterToolData.isError).toBe(false);
      expect(masterToolData.citation.profileId).toBe("dahlia");
      expect(JSON.stringify(masterToolData)).toContain("Dahlia Inhaler");

      // Verify all 5 remaining voice tools also execute cleanly against strict MCP schemas
      const remainingCalls: Array<{ name: string; args: Record<string, unknown> }> = [
        { name: "get_profile_dossier", args: { profile: "default" } },
        { name: "search_health_records", args: { profile: "default", query: "allergies" } },
        { name: "list_conditions", args: { profile: "default", clinicalStatus: "active", limit: 10 } },
        { name: "get_visit_notes", args: { profile: "default", limit: 5 } },
        { name: "query_vitals_range", args: { profile: "default", type: "sleep", days: 14 } },
      ];
      for (const tc of remainingCalls) {
        const tr = await fetch(`${base}/api/assistant/voice/tool`, {
          method: "POST",
          headers: {
            Authorization: "Bearer master-http-token-12345",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            profile: "default",
            callId: `call_${tc.name}`,
            name: tc.name,
            arguments: tc.args,
          }),
        });
        expect(tr.status).toBe(200);
        const td = (await tr.json()) as { isError: boolean; name: string };
        expect(td.isError).toBe(false);
        expect(td.name).toBe(tc.name);
      }

      // Dahlia-scoped viewer attempts to ask voice tool for Joe's ("default") medications -> blocked!
      const crossProfileToolRes = await fetch(`${base}/api/assistant/voice/tool`, {
        method: "POST",
        headers: {
          Cookie: dahliaCookie,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          profile: "dahlia",
          callId: "call_2",
          name: "list_medications",
          arguments: { profile: "default", status: "active" },
        }),
      });
      expect(crossProfileToolRes.status).toBe(200);
      const crossProfileToolData = (await crossProfileToolRes.json()) as { isError: boolean; result: unknown };
      expect(crossProfileToolData.isError).toBe(true);
      expect(JSON.stringify(crossProfileToolData)).not.toContain("Joe Daily Med");
    } finally {
      cache.close();
    }
  });
});
