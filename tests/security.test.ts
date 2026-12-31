import type { Server } from "node:http";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLogger, redact, redactValue } from "../src/logger.js";
import { assertBindHostAllowed, isAllowedHostHeader, isAllowedOrigin, isLoopbackHost } from "../src/mcp/http-guard.js";
import { safeErrorMessage, sanitizeClinicalText } from "../src/mcp/sanitize.js";
import { startHttp } from "../src/mcp/server.js";
import { PlaceholderPharmacyAdapter } from "../src/adapters/pharmacy-placeholder/interface.js";
import { loadConfig } from "../src/config.js";
import type { HealthCache } from "../src/storage/db.js";
import { TEST_NOW } from "./helpers.js";
import { seededCache } from "./seed.js";

describe("redaction & sanitization", () => {
  it("redacts bearer tokens, JWTs, codes and secret keys", () => {
    const s = redact(
      "Authorization: Bearer abc.def-123 code=AUTHCODE&state=XYZ eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
    );
    expect(s).not.toMatch(/abc\.def-123|AUTHCODE|XYZ|eyJhbGci/);
    expect(redactValue({ access_token: "t", nested: { refresh_token: "r", ok: 1 } })).toEqual({
      access_token: "[REDACTED]",
      nested: { refresh_token: "[REDACTED]", ok: 1 },
    });
  });

  it("logger writes JSON lines to its sink only (stderr by default) with redaction", () => {
    const lines: string[] = [];
    const log = createLogger("debug", (l) => lines.push(l));
    log.info("token exchange", { access_token: "secret-token", status: 200 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain("secret-token");
    expect(JSON.parse(lines[0]!).meta.status).toBe(200);
  });

  it("hides unknown internal errors from MCP clients", () => {
    expect(safeErrorMessage(new Error("SQLITE_CORRUPT at /home/user/.chartbridge-mcp"))).toMatch(/Internal error/);
  });

  it("truncates very long notes and strips control characters", () => {
    const out = sanitizeClinicalText("a\u0000b".repeat(10), 5);
    expect(out.startsWith("abab")).toBe(true);
    expect(out).toContain("[truncated]");
  });
});

describe("loopback enforcement", () => {
  it("allows loopback and refuses other interfaces unless overridden", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("[::1]")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
    expect(() => assertBindHostAllowed("0.0.0.0", false)).toThrow(/Refusing/);
    const warnings: string[] = [];
    assertBindHostAllowed("0.0.0.0", true, createLogger("warn", (l) => warnings.push(l)));
    expect(warnings[0]).toContain("NON-LOOPBACK");
  });

  it("validates Host and Origin headers against DNS rebinding", () => {
    expect(isAllowedHostHeader("127.0.0.1:3333", 3333)).toBe(true);
    expect(isAllowedHostHeader("evil.example.test:3333", 3333)).toBe(false);
    expect(isAllowedHostHeader(undefined, 3333)).toBe(false);
    expect(isAllowedOrigin(undefined, 3333)).toBe(true);
    expect(isAllowedOrigin("https://evil.example.test", 3333)).toBe(false);
  });
});

describe("loopback HTTP transport", () => {
  let cache: HealthCache;
  let server: Server;
  let base: string;
  const silent = createLogger("error", () => undefined);

  beforeAll(async () => {
    cache = await seededCache();
    server = await startHttp({ reader: cache, now: () => TEST_NOW }, silent, { host: "127.0.0.1", port: 0 });
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    cache.close();
  });

  const rpc = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
      body: JSON.stringify(body),
    });

  it("refuses to start on a non-loopback host", async () => {
    await expect(startHttp({ reader: cache }, silent, { host: "0.0.0.0", port: 0 })).rejects.toThrow(/Refusing/);
  });

  it("serves tools/list over stateless Streamable HTTP", async () => {
    const res = await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: { tools: Array<{ name: string }> } };
    expect(json.result.tools).toHaveLength(11);
  });

  it("serves a tool call", async () => {
    const res = await rpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "list_medications", arguments: { status: "all" } },
    });
    const json = (await res.json()) as { result: { structuredContent: { count: number } } };
    expect(json.result.structuredContent.count).toBe(2);
  });

  it("serves the local-only web dashboard and read-only JSON APIs with strict CSP", async () => {
    const htmlRes = await fetch(`${base}/`);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get("content-type")).toContain("text/html");
    expect(htmlRes.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(await htmlRes.text()).toContain("ChartBridge");

    const liveRes = await fetch(`${base}/api/live?tzOffsetMinutes=0`);
    expect(liveRes.status).toBe(200);
    const live = (await liveRes.json()) as { latestHeartRate: { value: number } | null; todaySteps: { hourly: unknown[] } };
    expect(live.latestHeartRate?.value).toBeGreaterThan(0);
    expect(live.todaySteps.hourly).toHaveLength(24);

    const detailRes = await fetch(`${base}/api/detail?type=heart-rate&hours=720&bucketMinutes=60`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as { type: string; totalMatching: number };
    expect(detail.type).toBe("heart-rate");
    expect(detail.totalMatching).toBeGreaterThan(0);

    const overviewRes = await fetch(`${base}/api/overview?days=30`);
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as { metrics: Array<{ type: string }> };
    expect(overview.metrics.some((m) => m.type === "steps")).toBe(true);

    const recordsRes = await fetch(`${base}/api/records`);
    expect(recordsRes.status).toBe(200);
    const records = (await recordsRes.json()) as { records: { medications: unknown[] } };
    expect(records.records.medications).toHaveLength(2);
  });

  it("rejects foreign Origin headers and non-POST methods", async () => {
    const res = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/list" }, { Origin: "https://evil.example.test" });
    expect(res.status).toBe(403);
    expect((await fetch(`${base}/api/overview`, { headers: { Origin: "https://evil.example.test" } })).status).toBe(403);
    expect((await fetch(`${base}/mcp`)).status).toBe(405);
    expect((await fetch(`${base}/other`, { method: "POST" })).status).toBe(404);
  });

  it("enforces Bearer, capability-URL, and session-cookie auth when authToken is set", async () => {
    const secret = "test-secret-token-123456";
    const authedServer = await startHttp({ reader: cache, now: () => TEST_NOW }, silent, {
      host: "127.0.0.1",
      port: 0,
      authToken: secret,
    });
    const authedBase = `http://127.0.0.1:${(authedServer.address() as { port: number }).port}`;
    try {
      // Public healthz, icon, and legal pages work without auth
      expect((await fetch(`${authedBase}/healthz`)).status).toBe(200);
      const iconRes = await fetch(`${authedBase}/icon.png`);
      expect(iconRes.status).toBe(200);
      expect(iconRes.headers.get("content-type")).toBe("image/png");
      expect((await fetch(`${authedBase}/favicon.ico`)).status).toBe(200);

      const privacyRes = await fetch(`${authedBase}/privacy`);
      expect(privacyRes.status).toBe(200);
      expect(await privacyRes.text()).toContain("Privacy Policy");

      const termsRes = await fetch(`${authedBase}/terms`);
      expect(termsRes.status).toBe(200);
      expect(await termsRes.text()).toContain("Terms of Use");

      // Unauthenticated dashboard renders sign-in page, and API/MCP reject with 401
      const loginHtml = await (await fetch(`${authedBase}/`)).text();
      expect(loginHtml).toContain("Unlock Health Hub");
      expect(loginHtml).toContain("/icon.png");
      expect((await fetch(`${authedBase}/api/overview`)).status).toBe(401);
      expect(
        (
          await fetch(`${authedBase}/mcp`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
          })
        ).status,
      ).toBe(401);

      // Bearer header on /mcp succeeds
      const bearerRes = await fetch(`${authedBase}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      });
      expect(bearerRes.status).toBe(200);

      // Capability URL /mcp/<token> succeeds
      const capRes = await fetch(`${authedBase}/mcp/${secret}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }),
      });
      expect(capRes.status).toBe(200);

      // Login sets HttpOnly cookie that unlocks dashboard API
      const loginRes = await fetch(`${authedBase}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: secret }),
      });
      expect(loginRes.status).toBe(200);
      const setCookie = loginRes.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("cb_session=");
      expect(setCookie).toContain("HttpOnly");
      const cookiePair = setCookie.split(";")[0]!;
      expect((await fetch(`${authedBase}/api/overview`, { headers: { Cookie: cookiePair } })).status).toBe(200);
    } finally {
      await new Promise((r) => authedServer.close(r));
    }
  });
});

describe("pharmacy placeholder", () => {
  it("is inert: unconfigured, no write capability, throws without network", async () => {
    const adapter = new PlaceholderPharmacyAdapter();
    expect(adapter.isConfigured()).toBe(false);
    expect(adapter.capabilities.writeActions).toBe(false);
    const original = globalThis.fetch;
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      throw new Error("network");
    }) as typeof fetch;
    try {
      await expect(adapter.listPrescriptions()).rejects.toThrow(/Phase 2 placeholder/);
      expect(called).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("contains no network or scraping code", () => {
    const src = readFileSync("src/adapters/pharmacy-placeholder/interface.ts", "utf8");
    expect(src).not.toMatch(/fetch\(|https?:\/\/|puppeteer|playwright|cheerio|XMLHttpRequest/);
  });
});

describe("configuration", () => {
  it("has no built-in credentials and defaults redirects to loopback", () => {
    const cfg = loadConfig({});
    expect(cfg.epic).toBeUndefined();
    expect(cfg.google).toBeUndefined();
    expect(cfg.cacheEncryption).toBe(true);
    const withEpic = loadConfig({ EPIC_FHIR_BASE_URL: "https://fhir.example.test/R4", EPIC_CLIENT_ID: "synthetic" });
    expect(withEpic.epic?.redirectUri).toBe("http://127.0.0.1:4123/callback");
  });
});

/** Zero-telemetry audit: every absolute URL in src/ must point at an expected host. */
describe("zero telemetry (static audit)", () => {
  const ALLOWED_HOSTS = new Set([
    "health.googleapis.com",
    "accounts.google.com",
    "oauth2.googleapis.com",
    "www.googleapis.com",
    "developers.google.com",
    // Optional BYOK assistant endpoints (invoked only when user configures GEMINI_API_KEY or OPENAI_API_KEY)
    "generativelanguage.googleapis.com",
    "api.openai.com",
    "127.0.0.1",
    "localhost",
    // FHIR / terminology system URIs (identifiers, never fetched)
    "loinc.org",
    "hl7.org",
    "snomed.info",
    "terminology.hl7.org",
    "www.nlm.nih.gov",
  ]);

  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : [p];
    });

  it("only references allowlisted hosts in source code", () => {
    const offenders: string[] = [];
    for (const f of files("src")) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/https?:\/\/([a-zA-Z0-9.-]+|\[[^\]]+\])/g)) {
        const host = m[1]!.replace(/^\[|\]$/g, "");
        if (!ALLOWED_HOSTS.has(host) && host !== "::1") offenders.push(`${f}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("ships no analytics/telemetry dependencies", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["@modelcontextprotocol/sdk", "better-sqlite3", "zod"]);
  });
});
