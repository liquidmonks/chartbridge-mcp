/**
 * MCP server wiring (official @modelcontextprotocol/sdk) for stdio and loopback HTTP.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { FetchLike } from "../auth/oauth.js";
import { createSyntheticDemoContext } from "../assistant/demo.js";
import { getAssistantContextSummary, runMarlowChat } from "../assistant/marlow.js";
import {
  OAUTH_TX_COOKIE,
  beginWebGoogleSignIn,
  buildSessionCookieHeader,
  clearOAuthTxCookieHeader,
  clearSessionCookieHeader,
  completeWebGoogleSignIn,
  createEmailSessionCookieValue,
  verifyEmailSessionCookieValue,
  type WebGoogleAuthConfig,
} from "../auth/web-auth.js";
import type { AssistantConfig } from "../config.js";
import type { Logger } from "../logger.js";
import { mergeProfiles, normalizeProfileId } from "../profiles.js";
import {
  renderAuthErrorHtml,
  renderDashboardHtml,
  renderLoginHtml,
  renderPrivacyHtml,
  renderTermsHtml,
} from "../web/dashboard.js";
import { allowedHostHeaders, allowedOrigins, assertBindHostAllowed, isAllowedHostHeader, isAllowedOrigin } from "./http-guard.js";
import { safeErrorMessage } from "./sanitize.js";
import { TOOL_METADATA, TOOL_NAMES, buildLiveVitalsSnapshot, inputSchemas, runTool, type ToolContext } from "./tools.js";

export const SERVER_NAME = "chartbridge-mcp";
export const SERVER_VERSION = "0.1.0";

export const PROMPT_NAMES = [
  "summarize_chart",
  "explain_medications_and_conditions",
  "review_google_health_trends",
  "prepare_doctor_visit",
] as const;

export function createMcpServer(ctx: ToolContext, log?: Logger): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      capabilities: { tools: {}, prompts: {} },
      instructions:
        "ChartBridge MCP exposes the user's own health records (Epic SMART on FHIR R4 / LiveWell and Google Health v4) " +
        "from a local encrypted cache via read-only tools. Call `list_profiles` to discover available profiles (default/primary " +
        "and any secondary profiles) and pass optional `profile` to query a specific person's records. Always cite source " +
        "attribution and dates. ChartBridge is not a medical device; never present output as a clinical diagnosis or substitute " +
        "for a licensed healthcare professional.",
    },
  );

  for (const name of TOOL_NAMES) {
    server.registerTool(
      name,
      {
        title: TOOL_METADATA[name].title,
        description: TOOL_METADATA[name].description,
        inputSchema: inputSchemas[name],
        annotations: {
          title: TOOL_METADATA[name].title,
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      async (args: unknown) => {
        const started = Date.now();
        try {
          const result = runTool(name, ctx, args) as Record<string, unknown>;
          // Log tool name and timing only — never arguments or results (may contain PHI).
          log?.debug("tool call ok", { tool: name, ms: Date.now() - started });
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
          };
        } catch (err) {
          log?.warn("tool call failed", { tool: name, ms: Date.now() - started, error: safeErrorMessage(err) });
          return { content: [{ type: "text" as const, text: safeErrorMessage(err) }], isError: true };
        }
      },
    );
  }

  server.registerPrompt(
    "summarize_chart",
    {
      title: "Summarize my health chart",
      description: "Plain-English summary of allergies, conditions, active medications, recent visit notes, and Google Health trends.",
    },
    () => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              "Use the ChartBridge MCP tools (`get_patient_summary`, `list_conditions`, `list_medications`, `get_google_health_overview`, and `get_visit_notes`) " +
              "to create a clear, plain-English summary of my health chart. Group by: (1) Allergies & key safety flags, (2) Active conditions, " +
              "(3) Active medications with doses, (4) Recent Google Health activity/vitals trends, and (5) Recent visit notes. Cite dates and sources, " +
              "and remind me to verify any medical decisions with my clinician.",
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "explain_medications_and_conditions",
    {
      title: "Explain my medications & conditions",
      description: "Plain-English explanation of active medications, doses, conditions, and smart questions to ask a doctor.",
    },
    () => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              "Call `list_medications` (status: active), `list_conditions` (clinicalStatus: active), and `get_patient_summary`. " +
              "Explain each medication and condition in everyday plain English—what it is generally used for, how they relate to each other if applicable, " +
              "and 3–5 helpful questions I could ask my doctor or pharmacist. Do not tell me to stop or change any medication on my own.",
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "review_google_health_trends",
    {
      title: "Review my Google Health trends",
      description: "Plain-English breakdown of recent steps, heart rate, resting HR, sleep, SpO2, weight, calories, active minutes, floors, and workouts.",
      argsSchema: {
        days: z.string().optional().describe("Lookback window in days (e.g. 7, 30, 90)."),
      },
    },
    (args) => {
      const days = args.days && /^\d+$/.test(args.days) ? Number(args.days) : 30;
      return {
        messages: [
          {
            role: "user" as const,
            content: {
              type: "text" as const,
              text:
                `Call \`get_google_health_overview\` with \`days: ${Math.min(Math.max(days, 1), 365)}\`. ` +
                "Summarize my recent trends across every available metric (steps, heart rate, resting heart rate, sleep, oxygen saturation, weight, " +
                "active minutes, calories, floors, workouts). Highlight steady patterns, notable highs/lows, and practical observations in plain English.",
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "prepare_doctor_visit",
    {
      title: "Prepare for my next doctor visit",
      description: "Structured pre-visit brief combining Epic/LiveWell records and Google Health trends with suggested clinician questions.",
      argsSchema: {
        focus: z.string().optional().describe("Optional focus topic for the appointment (e.g. blood pressure, sleep, annual physical)."),
      },
    },
    (args) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              "Call `get_patient_summary`, `list_conditions`, `list_medications`, `get_google_health_overview`, and `get_visit_notes`. " +
              `Prepare a concise, one-page pre-visit brief for my upcoming doctor's appointment${args.focus ? ` focused on: ${args.focus}` : ""}. ` +
              "Include: current active conditions & medications, recent wearable/vital trends, items from recent visit notes that may need follow-up, " +
              "and 5 concrete questions to ask my doctor.",
          },
        },
      ],
    }),
  );

  return server;
}

export async function startStdio(ctx: ToolContext, log: Logger): Promise<McpServer> {
  const server = createMcpServer(ctx, log);
  await server.connect(new StdioServerTransport());
  log.info("ChartBridge MCP listening on stdio");
  return server;
}

export interface ProfileStatus {
  id: string;
  label: string;
  isDefault: boolean;
  connected: {
    googleHealth: boolean;
    epic: boolean;
  };
  lastSyncAt: string | null;
}

export interface HttpOptions {
  host: string;
  port: number;
  allowNonLoopback?: boolean;
  /** Extra Host header values permitted (e.g. reverse-proxied public domain). */
  extraAllowedHosts?: string[];
  /** Extra Origin header values permitted when reverse-proxied behind HTTPS. */
  extraAllowedOrigins?: string[];
  /** Optional shared secret enabling Bearer, capability-URL, and session-cookie auth. */
  authToken?: string;
  /** Optional Google Sign-In (OIDC + PKCE + email allowlist) for the web dashboard. */
  webGoogleAuth?: WebGoogleAuthConfig;
  /** Optional custom fetch implementation for Google Sign-In token exchange (tests). */
  webAuthFetch?: FetchLike;
  /** Optional public HTTPS base URL displayed in the dashboard when reverse-proxied. */
  publicBaseUrl?: string;
  /** Interval in seconds for background Google Health live sync (0 = disabled). */
  autoSyncSeconds?: number;
  maxBodyBytes?: number;
  /** Optional profile status provider for GET /api/profiles. */
  getProfiles?: () => Promise<ProfileStatus[]>;
  /** Optional fast live Google Health sync callback (POST /api/sync?mode=live). */
  onLiveSync?: (profile?: string) => Promise<Array<{ source: string; profile?: string; ok: boolean; error?: string; counts?: Record<string, number>; warnings: string[] }>>;
  /** Optional full sync callback triggered by POST /api/sync from the dashboard. */
  onSync?: (profile?: string) => Promise<Array<{ source: string; profile?: string; ok: boolean; error?: string; counts?: Record<string, number>; warnings: string[] }>>;
  /** Optional BYOK LLM configuration for Marlow (the floating ChartBridge health guide). */
  assistant?: AssistantConfig;
  /** Optional custom fetch implementation for Marlow LLM calls (tests). */
  assistantFetch?: FetchLike;
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function sessionCookieValue(authToken: string): string {
  return createHmac("sha256", authToken).update("chartbridge-dashboard-session-v1").digest("hex");
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
  }
  return out;
}

function isAuthorizedRequest(
  req: IncomingMessage,
  authToken: string | undefined,
  webGoogleAuth: WebGoogleAuthConfig | undefined,
  pathToken?: string,
): boolean {
  if (!authToken && !webGoogleAuth) return true;
  if (authToken) {
    if (pathToken && safeEqual(pathToken, authToken)) return true;
    const auth = req.headers.authorization;
    if (typeof auth === "string" && auth.startsWith("Bearer ")) {
      if (safeEqual(auth.slice(7).trim(), authToken)) return true;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const sess = cookies.cb_session;
  if (sess) {
    if (authToken && safeEqual(sess, sessionCookieValue(authToken))) return true;
    if (webGoogleAuth) {
      const signingSecret = authToken ?? webGoogleAuth.clientSecret;
      if (verifyEmailSessionCookieValue(signingSecret, sess, webGoogleAuth.allowedEmails)) return true;
    }
  }
  return false;
}

async function readJsonBody(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error("Request body too large");
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const DASHBOARD_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:;";

function loadAppIcon(): Buffer | null {
  const candidates = [
    new URL("../web/chartbridge-icon-256.png", import.meta.url),
    new URL("../../assets/chartbridge-icon-256.png", import.meta.url),
  ];
  for (const url of candidates) {
    if (existsSync(url)) return readFileSync(url);
  }
  return null;
}

/**
 * Stateless Streamable HTTP transport + web dashboard on loopback (optionally behind a
 * reverse proxy with Bearer / capability-URL / session-cookie authentication).
 */
export async function startHttp(ctx: ToolContext, log: Logger, opts: HttpOptions): Promise<HttpServer> {
  assertBindHostAllowed(opts.host, Boolean(opts.allowNonLoopback), log);
  const maxBody = opts.maxBodyBytes ?? 1_000_000;
  const authToken = opts.authToken;
  const appIcon = loadAppIcon();
  const assistantCfg: AssistantConfig = opts.assistant ?? {
    geminiApiKey: undefined,
    openaiApiKey: undefined,
    model: undefined,
    timeZone: "America/Chicago",
  };
  let demoEnv: ReturnType<typeof createSyntheticDemoContext> | undefined;
  const getDemoCtx = (): ToolContext => {
    if (!demoEnv) demoEnv = createSyntheticDemoContext(ctx.now);
    return demoEnv.ctx;
  };

  const httpServer = createHttpServer(async (req, res) => {
    const port = (httpServer.address() as { port: number }).port;
    const extraHosts = opts.extraAllowedHosts ?? [];
    const extraOrigins = opts.extraAllowedOrigins ?? [];
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (!isAllowedHostHeader(req.headers.host, port, extraHosts) || !isAllowedOrigin(req.headers.origin, port, extraOrigins)) {
      res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Forbidden host or origin" }));
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    // Public unauthenticated health probe (zero PHI, zero counts).
    if (url.pathname === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true }));
      return;
    }

    // Public app icon & legal pages (zero PHI; required by Epic OAuth consent links).
    if (url.pathname === "/icon.png" || url.pathname === "/favicon.ico") {
      if (req.method !== "GET") {
        res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      if (!appIcon) {
        res.writeHead(404, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Not found" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" }).end(appIcon);
      return;
    }

    if (url.pathname === "/privacy" || url.pathname === "/terms") {
      if (req.method !== "GET") {
        res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      const html = url.pathname === "/privacy" ? renderPrivacyHtml() : renderTermsHtml();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": DASHBOARD_CSP }).end(html);
      return;
    }

    // Zero-PHI synthetic showcase sandbox (`/demo`) for safe UI & Marlow testing without patient data.
    if (url.pathname === "/demo") {
      if (req.method !== "GET") {
        res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      const mcpUrl = `${opts.publicBaseUrl ?? `http://${opts.host}:${port}`}/mcp`;
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": DASHBOARD_CSP })
        .end(renderDashboardHtml(mcpUrl, { showSignOut: false, apiBase: "/api/demo", demoBanner: true }));
      return;
    }

    const webGoogleAuth = opts.webGoogleAuth;
    const authEnabled = Boolean(authToken || webGoogleAuth);
    const isHttps = req.headers["x-forwarded-proto"] === "https" || Boolean(opts.publicBaseUrl?.startsWith("https://"));
    const webCallbackUri =
      webGoogleAuth?.redirectUri ?? `${opts.publicBaseUrl ?? `http://${opts.host}:${port}`}/auth/google/callback`;

    // Google Sign-In for the web dashboard (OIDC Authorization Code + PKCE + email allowlist).
    if (url.pathname === "/auth/google") {
      if (req.method !== "GET") {
        res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      if (!webGoogleAuth) {
        res
          .writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": DASHBOARD_CSP })
          .end(renderAuthErrorHtml("Google Sign-In is not configured on this instance."));
        return;
      }
      const signingSecret = authToken ?? webGoogleAuth.clientSecret;
      const { authorizeUrl, txCookieHeader } = beginWebGoogleSignIn(webGoogleAuth, webCallbackUri, signingSecret, isHttps);
      res.writeHead(302, { Location: authorizeUrl, "Set-Cookie": txCookieHeader }).end();
      return;
    }

    if (url.pathname === "/auth/google/callback") {
      if (req.method !== "GET") {
        res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      if (!webGoogleAuth) {
        res
          .writeHead(404, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": DASHBOARD_CSP })
          .end(renderAuthErrorHtml("Google Sign-In is not configured on this instance."));
        return;
      }
      const signingSecret = authToken ?? webGoogleAuth.clientSecret;
      const cookies = parseCookies(req.headers.cookie);
      const outcome = await completeWebGoogleSignIn({
        cfg: webGoogleAuth,
        redirectUri: webCallbackUri,
        signingSecret,
        txCookieValue: cookies[OAUTH_TX_COOKIE],
        code: url.searchParams.get("code"),
        state: url.searchParams.get("state"),
        error: url.searchParams.get("error"),
        fetchImpl: opts.webAuthFetch,
      });
      if (!outcome.ok) {
        log.warn("web google sign-in rejected", { status: outcome.status });
        res
          .writeHead(outcome.status, {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy": DASHBOARD_CSP,
            "Set-Cookie": clearOAuthTxCookieHeader(isHttps),
          })
          .end(renderAuthErrorHtml(outcome.reason));
        return;
      }
      const sessionVal = createEmailSessionCookieValue(signingSecret, outcome.email);
      log.info("web google sign-in succeeded");
      res
        .writeHead(302, {
          Location: "/",
          "Set-Cookie": [clearOAuthTxCookieHeader(isHttps), buildSessionCookieHeader(sessionVal, isHttps)],
        })
        .end();
      return;
    }

    // Session login / logout endpoints when CHARTBRIDGE_HTTP_AUTH_TOKEN or webGoogleAuth is configured.
    if (url.pathname === "/api/login") {
      if (req.method !== "POST") {
        res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      if (!authToken) {
        res.writeHead(webGoogleAuth ? 403 : 200, { "Content-Type": "application/json" }).end(
          JSON.stringify(webGoogleAuth ? { error: "Use Sign in with Google" } : { ok: true }),
        );
        return;
      }
      let body: unknown;
      try {
        body = await readJsonBody(req, 16_384);
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Invalid JSON" }));
        return;
      }
      const candidate = typeof (body as { token?: unknown } | undefined)?.token === "string"
        ? (body as { token: string }).token
        : "";
      if (!safeEqual(candidate, authToken)) {
        res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }
      const cookie = buildSessionCookieHeader(sessionCookieValue(authToken), isHttps);
      res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": cookie }).end(JSON.stringify({ ok: true }));
      return;
    }

    if (url.pathname === "/api/logout") {
      if (req.method !== "POST") {
        res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      res
        .writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": [clearSessionCookieHeader(isHttps), clearOAuthTxCookieHeader(isHttps)],
        })
        .end(JSON.stringify({ ok: true }));
      return;
    }

    // Web browser dashboard (shows sign-in gate when auth is enabled and request is unauthenticated).
    if (url.pathname === "/" || url.pathname === "/index.html") {
      if (req.method !== "GET") {
        res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      if (!isAuthorizedRequest(req, authToken, webGoogleAuth)) {
        res
          .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": DASHBOARD_CSP })
          .end(renderLoginHtml({ googleSignInEnabled: Boolean(webGoogleAuth), tokenLoginEnabled: Boolean(authToken) }));
        return;
      }
      const mcpUrl = `${opts.publicBaseUrl ?? `http://${opts.host}:${port}`}/mcp`;
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": DASHBOARD_CSP })
        .end(renderDashboardHtml(mcpUrl, { showSignOut: authEnabled }));
      return;
    }

    // Read-only dashboard APIs, Marlow assistant, & manual sync (all `/api/*` require auth; `/api/demo/*` uses synthetic in-memory sandbox).
    const isDemoApi = url.pathname.startsWith("/api/demo/");
    const apiPath = isDemoApi ? `/api/${url.pathname.slice("/api/demo/".length)}` : url.pathname;
    const isDashboardApi =
      apiPath === "/api/profiles" ||
      apiPath === "/api/live" ||
      apiPath === "/api/detail" ||
      apiPath === "/api/overview" ||
      apiPath === "/api/records" ||
      apiPath === "/api/search" ||
      apiPath === "/api/sync" ||
      apiPath === "/api/assistant/context" ||
      apiPath === "/api/assistant/chat";

    if (isDashboardApi) {
      if (!isDemoApi && !isAuthorizedRequest(req, authToken, webGoogleAuth)) {
        res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }
      const activeCtx = isDemoApi ? getDemoCtx() : ctx;

      const parseQueryProfile = (): string | undefined => {
        const raw = url.searchParams.get("profile");
        if (raw === null || raw === "") return undefined;
        return normalizeProfileId(raw);
      };

      if (apiPath === "/api/profiles") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        const profiles: ProfileStatus[] =
          !isDemoApi && opts.getProfiles
            ? await opts.getProfiles()
            : mergeProfiles(activeCtx.profiles ?? [], activeCtx.reader.listProfiles?.() ?? []).map((p) => {
                const states = activeCtx.reader.syncStates(p.id);
                const googleSync = states.find((s) => s.source === "google-health");
                const epicSync = states.find((s) => s.source === "epic-fhir");
                return {
                  id: p.id,
                  label: p.label,
                  isDefault: p.isDefault,
                  connected: { googleHealth: Boolean(googleSync), epic: Boolean(epicSync) },
                  lastSyncAt: googleSync?.lastSyncAt ?? epicSync?.lastSyncAt ?? null,
                };
              });
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ profiles }));
        return;
      }

      if (apiPath === "/api/assistant/context") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        try {
          const profile = parseQueryProfile();
          const summary = getAssistantContextSummary(activeCtx, assistantCfg, profile, isDemoApi);
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(summary));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err instanceof Error ? err.message : safeErrorMessage(err) }));
        }
        return;
      }

      if (apiPath === "/api/assistant/chat") {
        if (req.method !== "POST") {
          res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        let body: unknown;
        try {
          body = await readJsonBody(req, Math.min(maxBody, 128_000));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Invalid JSON body" }));
          return;
        }
        try {
          const reply = await runMarlowChat(activeCtx, assistantCfg, body, {
            log,
            fetchImpl: opts.assistantFetch,
            forceLocal: isDemoApi,
          });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err instanceof Error ? err.message.slice(0, 240) : "Assistant request failed" }));
        }
        return;
      }

      if (apiPath === "/api/detail") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        const type = url.searchParams.get("type") ?? "";
        const rawHours = Number(url.searchParams.get("hours") ?? "24");
        const rawBucket = url.searchParams.get("bucketMinutes");
        const bucketMinutes = rawBucket ? Number(rawBucket) : undefined;
        try {
          const profile = parseQueryProfile();
          const result = runTool("query_vitals_range", activeCtx, {
            profile,
            type,
            hoursBack: Number.isFinite(rawHours) ? Math.min(Math.max(rawHours, 0.5), 24 * 3650) : 24,
            bucketMinutes: bucketMinutes && Number.isInteger(bucketMinutes) ? bucketMinutes : undefined,
            limit: 200,
          });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: safeErrorMessage(err) }));
        }
        return;
      }

      if (apiPath === "/api/live") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        let profile: string | undefined;
        try {
          profile = parseQueryProfile();
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: safeErrorMessage(err) }));
          return;
        }
        const rawTz = Number(url.searchParams.get("tzOffsetMinutes") ?? "0");
        const tzOffset = Number.isFinite(rawTz) ? rawTz : 0;
        const wantFresh = url.searchParams.get("fresh") === "1";
        const force = url.searchParams.get("force") === "1";
        if (!isDemoApi && (wantFresh || force) && opts.onLiveSync) {
          const googleSync = activeCtx.reader.syncStates(profile).find((s) => s.source === "google-health");
          const ageMs = googleSync ? Date.now() - Date.parse(googleSync.lastSyncAt) : Infinity;
          if (force || ageMs > 45_000) {
            try {
              await opts.onLiveSync(profile);
            } catch (err) {
              log.warn("on-demand live sync failed", { profile, error: safeErrorMessage(err) });
            }
          }
        }
        const result = buildLiveVitalsSnapshot(activeCtx, tzOffset, isDemoApi ? 0 : (opts.autoSyncSeconds ?? 0), profile);
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
        return;
      }

      if (apiPath === "/api/overview") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        try {
          const profile = parseQueryProfile();
          const rawDays = Number(url.searchParams.get("days") ?? "30");
          const days = Number.isInteger(rawDays) && rawDays >= 1 && rawDays <= 3650 ? rawDays : 30;
          const result = runTool("get_google_health_overview", activeCtx, { profile, days });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: safeErrorMessage(err) }));
        }
        return;
      }

      if (apiPath === "/api/records") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        try {
          const profile = parseQueryProfile();
          const payload = {
            generatedAt: (activeCtx.now?.() ?? new Date()).toISOString(),
            profile: normalizeProfileId(profile),
            records: activeCtx.reader.getAll(profile),
            syncStates: activeCtx.reader.syncStates(profile),
          };
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(payload));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: safeErrorMessage(err) }));
        }
        return;
      }

      if (apiPath === "/api/search") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        const q = (url.searchParams.get("q") ?? "").trim();
        if (q.length < 2) {
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ count: 0, items: [] }));
          return;
        }
        try {
          const profile = parseQueryProfile();
          const result = runTool("search_health_records", activeCtx, { profile, query: q.slice(0, 200), limit: 30 });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: safeErrorMessage(err) }));
        }
        return;
      }

      if (apiPath === "/api/sync") {
        if (req.method !== "POST") {
          res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        if (isDemoApi) {
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ summaries: [], mode: "demo", profile: "all" }));
          return;
        }
        let profile: string | undefined;
        try {
          profile = parseQueryProfile();
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: safeErrorMessage(err) }));
          return;
        }
        const liveMode = url.searchParams.get("mode") === "live";
        const runner = liveMode && opts.onLiveSync ? opts.onLiveSync : opts.onSync;
        if (!runner) {
          res.writeHead(501, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Sync is not wired in this mode" }));
          return;
        }
        try {
          const summaries = await runner(profile);
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ summaries, mode: liveMode ? "live" : "full", profile: profile ?? "all" }));
        } catch (err) {
          log.warn("dashboard sync failed", { profile, error: safeErrorMessage(err) });
          res.writeHead(500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Sync failed" }));
        }
        return;
      }
    }

    // MCP Streamable HTTP: supports `/mcp` (with Bearer header) and `/mcp/<token>` capability URL.
    const isExactMcp = url.pathname === "/mcp";
    const pathToken = url.pathname.startsWith("/mcp/") ? decodeURIComponent(url.pathname.slice(5)) : undefined;
    if (!isExactMcp && (!pathToken || pathToken.includes("/"))) {
      res.writeHead(404, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Not found" }));
      return;
    }
    if (!isAuthorizedRequest(req, authToken, webGoogleAuth, pathToken)) {
      res.writeHead(401, { "Content-Type": "application/json" }).end(
        JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized" }, id: null }),
      );
      return;
    }
    if (req.method !== "POST") {
      // Stateless mode: no server-initiated SSE stream or session deletion.
      res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(
        JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null }),
      );
      return;
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, maxBody);
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" }).end(
        JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }),
      );
      return;
    }

    // On-demand freshness: when an AI agent calls get_live_vitals and cache is >60s old, refresh once.
    if (
      opts.onLiveSync &&
      typeof body === "object" &&
      body !== null &&
      (body as { method?: unknown }).method === "tools/call" &&
      ((body as { params?: { name?: unknown } }).params?.name === "get_live_vitals")
    ) {
      const rawArgProfile = (body as { params?: { arguments?: { profile?: unknown } } }).params?.arguments?.profile;
      let reqProfile: string | undefined;
      if (typeof rawArgProfile === "string") {
        try {
          reqProfile = normalizeProfileId(rawArgProfile);
        } catch {
          reqProfile = undefined;
        }
      }
      const googleSync = ctx.reader.syncStates(reqProfile).find((s) => s.source === "google-health");
      const ageMs = googleSync ? Date.now() - Date.parse(googleSync.lastSyncAt) : Infinity;
      if (ageMs > 60_000) {
        try {
          await opts.onLiveSync(reqProfile);
        } catch (err) {
          log.warn("mcp on-demand live sync failed", { profile: reqProfile, error: safeErrorMessage(err) });
        }
      }
    }

    const server = createMcpServer(ctx, log);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      enableDnsRebindingProtection: true,
      allowedHosts: [...allowedHostHeaders(port), ...extraHosts],
      allowedOrigins: [...allowedOrigins(port), ...extraOrigins],
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      log.error("HTTP request handling failed", { error: safeErrorMessage(err) });
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" }).end(
          JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null }),
        );
      }
    }
  });

  httpServer.on("close", () => {
    demoEnv?.close();
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(opts.port, opts.host, () => resolve());
  });
  const port = (httpServer.address() as { port: number }).port;
  log.info("ChartBridge MCP & local dashboard listening on loopback HTTP", {
    dashboardUrl: `http://${opts.host}:${port}/`,
    mcpUrl: `http://${opts.host}:${port}/mcp`,
  });
  return httpServer;
}
