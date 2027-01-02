/**
 * MCP server wiring (official @modelcontextprotocol/sdk) for stdio and loopback HTTP.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  AccessControlManager,
  LoginRateLimiter,
  ProfileAccessDeniedError,
  canAccessProfile,
  createAccountSessionCookieValue,
  createScopedToolContext,
  defaultProfileForPrincipal,
  resolveAuthorizedProfile,
  verifyAccountSessionCookieToken,
  type AuthPrincipal,
  type ProfileScope,
} from "../auth/access-control.js";
import type { FetchLike } from "../auth/oauth.js";
import { createSyntheticDemoContext } from "../assistant/demo.js";
import {
  VoiceUnavailableError,
  getAssistantContextSummary,
  runMarlowChat,
  runMarlowVoiceTool,
  startMarlowVoiceSession,
} from "../assistant/marlow.js";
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

  const VOICE_AND_UNITS_RULE =
    " Speak warmly and naturally like a kind family doctor explaining things simply enough for a 5-year-old to understand, so every sentence sounds friendly if read out loud. " +
    "Always use US / English units only (pounds, miles, feet and inches, degrees Fahrenheit, calories—never metric kg, km, m, cm, °C, or kcal), " +
    "and spell out durations and wake-ups conversationally (for example, 'slept for 8 hours and 19 minutes' and 'woke up twice'—never telemetry shorthand like 'Awake: 72 (13%)' or '2x').";

  server.registerPrompt(
    "summarize_chart",
    {
      title: "Summarize my health chart",
      description: "Warm, plain-English doctor summary of allergies, conditions, active medications, recent visit notes, and Google Health trends in US units.",
    },
    () => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              "Use the ChartBridge MCP tools (`get_patient_summary`, `list_conditions`, `list_medications`, `get_google_health_overview`, and `get_visit_notes`) " +
              "to create a warm, everyday-English summary of my health chart. Group by: (1) Allergies & key safety flags, (2) Active conditions, " +
              "(3) Active medications with doses, (4) Recent Google Health activity/vitals stories, and (5) Recent visit notes. Cite dates and sources, " +
              "and remind me to verify any medical decisions with my clinician." +
              VOICE_AND_UNITS_RULE,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "explain_medications_and_conditions",
    {
      title: "Explain my medications & conditions",
      description: "Friendly, kid-simple plain-English explanation of active medications, doses, conditions, and smart questions to ask a doctor.",
    },
    () => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text:
              "Call `list_medications` (status: active), `list_conditions` (clinicalStatus: active), and `get_patient_summary`. " +
              "Explain each medication and condition in warm, everyday English—what job each medicine does in the body, how they fit together, " +
              "and 3–5 helpful questions I could ask my doctor or pharmacist. Do not tell me to stop or change any medication on my own." +
              VOICE_AND_UNITS_RULE,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "review_google_health_trends",
    {
      title: "Review my Google Health trends",
      description: "Conversational US-unit breakdown of recent steps, heart rate, resting heart rate, sleep, oxygen, weight in pounds, calories, miles, active minutes, stairs, and workouts.",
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
                "Tell me the story of my recent health habits across every available measurement (steps, distance in miles, heartbeats, resting heart rate, sleep, blood oxygen, weight in pounds, " +
                "active time, calories, stairs climbed, and workouts). Highlight steady rhythms and helpful observations in warm, conversational English." +
                VOICE_AND_UNITS_RULE,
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
      description: "Friendly one-page pre-visit summary combining Epic/LiveWell records and Google Health stories in US units with 5 questions for your doctor.",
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
              `Prepare a friendly, easy-to-read one-page summary for my upcoming doctor's appointment${args.focus ? ` focused on: ${args.focus}` : ""}. ` +
              "Include: current active conditions & medications, recent watch/vital trends in US units, items from recent visit notes to follow up on, " +
              "and 5 clear questions to ask my doctor." +
              VOICE_AND_UNITS_RULE,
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
  /** Optional role-based & profile-scoped access control manager (Google emails + username/password accounts). */
  accessControl?: AccessControlManager;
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

const AdminScopeField = z.union([z.literal("*"), z.array(z.string().min(1).max(32)).min(1).max(32)]);
const AdminAccessMutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("upsert_email"),
    email: z.string().min(3).max(254),
    allowedProfiles: AdminScopeField,
    label: z.string().max(64).optional(),
  }),
  z.object({
    action: z.literal("delete_email"),
    email: z.string().min(3).max(254),
  }),
  z.object({
    action: z.literal("upsert_account"),
    username: z.string().min(2).max(64),
    password: z.string().max(256).optional(),
    allowedProfiles: AdminScopeField,
    label: z.string().max(64).optional(),
  }),
  z.object({
    action: z.literal("delete_account"),
    username: z.string().min(2).max(64),
  }),
]);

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

function authenticateRequest(
  req: IncomingMessage,
  authToken: string | undefined,
  webGoogleAuth: WebGoogleAuthConfig | undefined,
  accessControl: AccessControlManager,
  signingSecret: string,
  pathToken?: string,
): AuthPrincipal | undefined {
  const authEnabled = Boolean(authToken || webGoogleAuth || accessControl.hasAnyConfiguredAuth());
  if (!authEnabled) {
    return { subject: "local", role: "master", allowedProfiles: "*", method: "token" };
  }
  if (authToken) {
    if (pathToken && safeEqual(pathToken, authToken)) {
      return { subject: "master-token", role: "master", allowedProfiles: "*", method: "token" };
    }
    const auth = req.headers.authorization;
    if (typeof auth === "string" && auth.startsWith("Bearer ")) {
      if (safeEqual(auth.slice(7).trim(), authToken)) {
        return { subject: "master-token", role: "master", allowedProfiles: "*", method: "token" };
      }
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const sess = cookies.cb_session;
  if (sess) {
    if (authToken && safeEqual(sess, sessionCookieValue(authToken))) {
      return { subject: "master-token", role: "master", allowedProfiles: "*", method: "token" };
    }
    const allowedEmails = accessControl.listAllowedGoogleEmails();
    if (allowedEmails.length > 0) {
      const emailPayload = verifyEmailSessionCookieValue(signingSecret, sess, allowedEmails);
      if (emailPayload) {
        return accessControl.getPrincipalForGoogleEmail(emailPayload.email);
      }
    }
    const accPayload = verifyAccountSessionCookieToken(signingSecret, sess);
    if (accPayload) {
      return accessControl.getPrincipalForAccountSession(accPayload.username, accPayload.ver);
    }
  }
  return undefined;
}

function clientIpKey(req: IncomingMessage): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0]!.trim().slice(0, 64);
  }
  return (req.socket.remoteAddress ?? "unknown").slice(0, 64);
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
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src 'self' blob:;";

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
  const ephemeralSecret = randomBytes(32).toString("hex");
  const accessControl =
    opts.accessControl ??
    new AccessControlManager({
      envEmailRules: new Map(
        (opts.webGoogleAuth?.allowedEmails ?? []).map((email) => [
          email.trim().toLowerCase(),
          { role: "master" as const, allowedProfiles: "*" as ProfileScope },
        ]),
      ),
    });
  const loginRateLimiter = new LoginRateLimiter();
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

  const listAllServerProfiles = async (): Promise<ProfileStatus[]> => {
    if (opts.getProfiles) return opts.getProfiles();
    return mergeProfiles(ctx.profiles ?? [], ctx.reader.listProfiles?.() ?? []).map((p) => {
      const states = ctx.reader.syncStates(p.id);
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
    const signingSecret = authToken ?? webGoogleAuth?.clientSecret ?? ephemeralSecret;
    const authEnabled = Boolean(authToken || webGoogleAuth || accessControl.hasAnyConfiguredAuth());
    const isHttps = req.headers["x-forwarded-proto"] === "https" || Boolean(opts.publicBaseUrl?.startsWith("https://"));
    const webCallbackUri =
      webGoogleAuth?.redirectUri ?? `${opts.publicBaseUrl ?? `http://${opts.host}:${port}`}/auth/google/callback`;

    // Google Sign-In for the web dashboard (OIDC Authorization Code + PKCE + Master/Scoped email policy).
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
      const cookies = parseCookies(req.headers.cookie);
      const effectiveCfg: WebGoogleAuthConfig = {
        ...webGoogleAuth,
        allowedEmails: accessControl.listAllowedGoogleEmails(),
      };
      const outcome = await completeWebGoogleSignIn({
        cfg: effectiveCfg,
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

    // Session login / logout endpoints (supports Master/Individual username+password AND Master access token).
    if (url.pathname === "/api/login") {
      if (req.method !== "POST") {
        res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      const ipKey = clientIpKey(req);
      if (loginRateLimiter.isRateLimited(ipKey)) {
        res
          .writeHead(429, { "Content-Type": "application/json", "Retry-After": "900" })
          .end(JSON.stringify({ error: "Too many failed sign-in attempts. Please wait a few minutes and try again." }));
        return;
      }
      if (!authToken && !accessControl.hasPasswordAccounts()) {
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
      const rawObj = (typeof body === "object" && body !== null ? body : {}) as {
        username?: unknown;
        password?: unknown;
        token?: unknown;
      };

      if (typeof rawObj.username === "string" && rawObj.username.trim() !== "") {
        const pwd = typeof rawObj.password === "string" ? rawObj.password : "";
        const authRes = accessControl.authenticateAccount(rawObj.username, pwd);
        if (!authRes) {
          loginRateLimiter.recordFailure(ipKey);
          res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Invalid username or password." }));
          return;
        }
        loginRateLimiter.clear(ipKey);
        const cookieVal = createAccountSessionCookieValue(signingSecret, authRes.principal.subject, authRes.sessionVersion);
        res
          .writeHead(200, { "Content-Type": "application/json", "Set-Cookie": buildSessionCookieHeader(cookieVal, isHttps) })
          .end(
            JSON.stringify({
              ok: true,
              viewer: {
                subject: authRes.principal.subject,
                role: authRes.principal.role,
                allowedProfiles: authRes.principal.allowedProfiles,
                defaultProfile: defaultProfileForPrincipal(authRes.principal),
              },
            }),
          );
        return;
      }

      if (!authToken) {
        loginRateLimiter.recordFailure(ipKey);
        res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Invalid credentials." }));
        return;
      }
      const candidate = typeof rawObj.token === "string" ? rawObj.token : "";
      if (!safeEqual(candidate, authToken)) {
        loginRateLimiter.recordFailure(ipKey);
        res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }
      loginRateLimiter.clear(ipKey);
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

    // Master-only Accounts & Access administration API (never available to profile-limited accounts or /demo).
    if (url.pathname === "/api/admin/access") {
      const principal = authenticateRequest(req, authToken, webGoogleAuth, accessControl, signingSecret);
      if (!principal) {
        res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }
      if (principal.role !== "master") {
        res.writeHead(403, { "Content-Type": "application/json" }).end(
          JSON.stringify({ error: "Forbidden: only Master accounts can manage logins and profile access." }),
        );
        return;
      }
      if (req.method === "GET") {
        const allProfs = await listAllServerProfiles();
        res.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            googleSignInConfigured: Boolean(webGoogleAuth),
            emailRules: accessControl.getEffectiveEmailRules(),
            accounts: accessControl.listPublicAccounts(),
            profiles: allProfs.map((p) => ({ id: p.id, label: p.label })),
          }),
        );
        return;
      }
      if (req.method === "POST") {
        let body: unknown;
        try {
          body = await readJsonBody(req, 32_768);
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Invalid JSON" }));
          return;
        }
        const parsed = AdminAccessMutationSchema.safeParse(body);
        if (!parsed.success) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(
            JSON.stringify({ error: parsed.error.issues.map((i) => i.message).join("; ") }),
          );
          return;
        }
        try {
          const cmd = parsed.data;
          if (cmd.action === "upsert_email") {
            accessControl.upsertGoogleEmailRule({
              email: cmd.email,
              allowedProfiles: cmd.allowedProfiles,
              label: cmd.label,
            });
          } else if (cmd.action === "delete_email") {
            accessControl.deleteGoogleEmailRule(cmd.email);
          } else if (cmd.action === "upsert_account") {
            accessControl.upsertPasswordAccount({
              username: cmd.username,
              password: cmd.password,
              allowedProfiles: cmd.allowedProfiles,
              label: cmd.label,
            });
          } else if (cmd.action === "delete_account") {
            accessControl.deletePasswordAccount(cmd.username, principal.method === "account" ? principal.subject : undefined);
          }
          res.writeHead(200, { "Content-Type": "application/json" }).end(
            JSON.stringify({
              ok: true,
              emailRules: accessControl.getEffectiveEmailRules(),
              accounts: accessControl.listPublicAccounts(),
            }),
          );
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" }).end(
            JSON.stringify({ error: err instanceof Error ? err.message : "Failed to update access rule" }),
          );
        }
        return;
      }
      res.writeHead(405, { Allow: "GET, POST", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }

    // Web browser dashboard (shows sign-in gate when auth is enabled and request is unauthenticated).
    if (url.pathname === "/" || url.pathname === "/index.html") {
      if (req.method !== "GET") {
        res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      const principal = authenticateRequest(req, authToken, webGoogleAuth, accessControl, signingSecret);
      if (!principal) {
        res
          .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": DASHBOARD_CSP })
          .end(
            renderLoginHtml({
              googleSignInEnabled: Boolean(webGoogleAuth),
              tokenLoginEnabled: Boolean(authToken),
              accountLoginEnabled: accessControl.hasPasswordAccounts(),
            }),
          );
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
      apiPath === "/api/assistant/chat" ||
      apiPath === "/api/assistant/voice/session" ||
      apiPath === "/api/assistant/voice/tool";

    if (isDashboardApi) {
      const demoPrincipal: AuthPrincipal = { subject: "demo", role: "master", allowedProfiles: "*", method: "token" };
      const principal = isDemoApi
        ? demoPrincipal
        : authenticateRequest(req, authToken, webGoogleAuth, accessControl, signingSecret);
      if (!principal) {
        res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }
      const activeCtx = isDemoApi ? getDemoCtx() : createScopedToolContext(ctx, principal);

      const parseAuthorizedQueryProfile = (): string | undefined => {
        const raw = url.searchParams.get("profile");
        const parsed = raw === null || raw === "" ? undefined : normalizeProfileId(raw);
        return isDemoApi ? parsed : resolveAuthorizedProfile(parsed, principal);
      };

      const writeApiError = (err: unknown, fallback?: string) => {
        if (err instanceof ProfileAccessDeniedError) {
          res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
          return;
        }
        const msg = fallback ?? (err instanceof Error ? safeErrorMessage(err) : "Bad request");
        res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: msg }));
      };

      if (apiPath === "/api/profiles") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        const rawProfiles: ProfileStatus[] = isDemoApi
          ? mergeProfiles(activeCtx.profiles ?? [], activeCtx.reader.listProfiles?.() ?? []).map((p) => {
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
            })
          : await listAllServerProfiles();

        const defaultProf = defaultProfileForPrincipal(principal);
        const profiles = rawProfiles
          .filter((p) => canAccessProfile(principal, p.id))
          .map((p) => ({ ...p, isDefault: p.id === defaultProf }));

        res.writeHead(200, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            profiles,
            viewer: {
              subject: principal.subject,
              label: principal.label,
              role: principal.role,
              allowedProfiles: principal.allowedProfiles,
              defaultProfile: defaultProf,
              method: principal.method,
            },
          }),
        );
        return;
      }

      if (apiPath === "/api/assistant/context") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        try {
          const profile = parseAuthorizedQueryProfile();
          const summary = getAssistantContextSummary(activeCtx, assistantCfg, profile, isDemoApi);
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(summary));
        } catch (err) {
          if (err instanceof ProfileAccessDeniedError) {
            res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
          } else {
            res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err instanceof Error ? err.message : safeErrorMessage(err) }));
          }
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
          const bodyObj = (typeof body === "object" && body !== null ? { ...(body as Record<string, unknown>) } : {}) as Record<string, unknown>;
          if (!isDemoApi) {
            const rawReqProf = typeof bodyObj.profile === "string" && bodyObj.profile.trim() !== "" ? bodyObj.profile : undefined;
            bodyObj.profile = resolveAuthorizedProfile(rawReqProf, principal) ?? defaultProfileForPrincipal(principal);
          }
          const reply = await runMarlowChat(activeCtx, assistantCfg, bodyObj, {
            log,
            fetchImpl: opts.assistantFetch,
            forceLocal: isDemoApi,
          });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
        } catch (err) {
          if (err instanceof ProfileAccessDeniedError) {
            res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
          } else if (err && typeof err === "object" && "issues" in err && Array.isArray((err as { issues: unknown[] }).issues)) {
            const firstIssue = (err as { issues: Array<{ path?: unknown[]; code?: string }> }).issues[0];
            const field = Array.isArray(firstIssue?.path) ? String(firstIssue.path[0] ?? "") : "";
            const friendly =
              field === "message" && firstIssue?.code === "too_big"
                ? "Please keep your question under 4,000 characters and try again."
                : field === "message"
                  ? "Please enter a question for Marlow."
                  : "That request couldn't be understood. Please try asking again.";
            res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: friendly }));
          } else {
            const msg = err instanceof Error ? safeErrorMessage(err).slice(0, 220) : "Sorry, Marlow couldn't check your records right now.";
            res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: msg }));
          }
        }
        return;
      }

      if (apiPath === "/api/assistant/voice/session") {
        if (req.method !== "POST") {
          res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        let body: unknown;
        try {
          body = await readJsonBody(req, Math.min(maxBody, 196_000));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Invalid JSON body" }));
          return;
        }
        try {
          const bodyObj = (typeof body === "object" && body !== null ? { ...(body as Record<string, unknown>) } : {}) as Record<string, unknown>;
          if (!isDemoApi) {
            const rawReqProf = typeof bodyObj.profile === "string" && bodyObj.profile.trim() !== "" ? bodyObj.profile : undefined;
            bodyObj.profile = resolveAuthorizedProfile(rawReqProf, principal) ?? defaultProfileForPrincipal(principal);
          }
          const session = await startMarlowVoiceSession(activeCtx, assistantCfg, bodyObj, {
            ownerSubject: `${principal.method}:${principal.subject}`,
            log,
            fetchImpl: opts.assistantFetch,
            isDemo: isDemoApi,
          });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(session));
        } catch (err) {
          if (err instanceof ProfileAccessDeniedError) {
            res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
          } else if (err instanceof VoiceUnavailableError) {
            res.writeHead(err.httpStatus, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
          } else if (err && typeof err === "object" && "issues" in err && Array.isArray((err as { issues: unknown[] }).issues)) {
            res.writeHead(400, { "Content-Type": "application/json" }).end(
              JSON.stringify({ error: "Couldn't read the browser audio handshake request. Please try starting voice again." }),
            );
          } else {
            const msg = err instanceof Error ? safeErrorMessage(err).slice(0, 220) : "Couldn't start Live Voice right now.";
            res.writeHead(502, { "Content-Type": "application/json" }).end(JSON.stringify({ error: msg }));
          }
        }
        return;
      }

      if (apiPath === "/api/assistant/voice/tool") {
        if (req.method !== "POST") {
          res.writeHead(405, { Allow: "POST", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        let body: unknown;
        try {
          body = await readJsonBody(req, Math.min(maxBody, 32_768));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Invalid JSON body" }));
          return;
        }
        try {
          const bodyObj = (typeof body === "object" && body !== null ? { ...(body as Record<string, unknown>) } : {}) as Record<string, unknown>;
          if (!isDemoApi) {
            const rawReqProf = typeof bodyObj.profile === "string" && bodyObj.profile.trim() !== "" ? bodyObj.profile : undefined;
            bodyObj.profile = resolveAuthorizedProfile(rawReqProf, principal) ?? defaultProfileForPrincipal(principal);
          }
          const out = runMarlowVoiceTool(activeCtx, assistantCfg, bodyObj, { isDemo: isDemoApi });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(out));
        } catch (err) {
          if (err instanceof ProfileAccessDeniedError) {
            res.writeHead(403, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
          } else if (err instanceof VoiceUnavailableError) {
            res.writeHead(err.httpStatus, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message }));
          } else if (err && typeof err === "object" && "issues" in err && Array.isArray((err as { issues: unknown[] }).issues)) {
            res.writeHead(400, { "Content-Type": "application/json" }).end(
              JSON.stringify({ error: "Invalid voice tool request." }),
            );
          } else {
            const msg = err instanceof Error ? safeErrorMessage(err).slice(0, 220) : "Voice tool call failed.";
            res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: msg }));
          }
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
          const profile = parseAuthorizedQueryProfile();
          const result = runTool("query_vitals_range", activeCtx, {
            profile,
            type,
            hoursBack: Number.isFinite(rawHours) ? Math.min(Math.max(rawHours, 0.5), 24 * 3650) : 24,
            bucketMinutes: bucketMinutes && Number.isInteger(bucketMinutes) ? bucketMinutes : undefined,
            limit: 200,
          });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
        } catch (err) {
          writeApiError(err);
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
          profile = parseAuthorizedQueryProfile();
        } catch (err) {
          writeApiError(err);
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
          const profile = parseAuthorizedQueryProfile();
          const rawDays = Number(url.searchParams.get("days") ?? "30");
          const days = Number.isInteger(rawDays) && rawDays >= 1 && rawDays <= 3650 ? rawDays : 30;
          const result = runTool("get_google_health_overview", activeCtx, { profile, days });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
        } catch (err) {
          writeApiError(err);
        }
        return;
      }

      if (apiPath === "/api/records") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        try {
          const profile = parseAuthorizedQueryProfile();
          const resolvedProf = profile ?? defaultProfileForPrincipal(principal);
          const payload = {
            generatedAt: (activeCtx.now?.() ?? new Date()).toISOString(),
            profile: normalizeProfileId(resolvedProf),
            records: activeCtx.reader.getAll(resolvedProf),
            syncStates: activeCtx.reader.syncStates(resolvedProf),
          };
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(payload));
        } catch (err) {
          writeApiError(err);
        }
        return;
      }

      if (apiPath === "/api/search") {
        if (req.method !== "GET") {
          res.writeHead(405, { Allow: "GET", "Content-Type": "application/json" }).end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }
        const q = (url.searchParams.get("q") ?? "").trim();
        let profile: string | undefined;
        try {
          profile = parseAuthorizedQueryProfile();
        } catch (err) {
          writeApiError(err);
          return;
        }
        if (q.length < 2) {
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ count: 0, items: [] }));
          return;
        }
        try {
          const result = runTool("search_health_records", activeCtx, { profile, query: q.slice(0, 200), limit: 30 });
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
        } catch (err) {
          writeApiError(err);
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
        const rawParam = url.searchParams.get("profile");
        const hasExplicitProfile = rawParam !== null && rawParam !== "";
        let profile: string | undefined;
        try {
          profile = parseAuthorizedQueryProfile();
        } catch (err) {
          writeApiError(err);
          return;
        }
        const liveMode = url.searchParams.get("mode") === "live";
        const runner = liveMode && opts.onLiveSync ? opts.onLiveSync : opts.onSync;
        if (!runner) {
          res.writeHead(501, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Sync is not wired in this mode" }));
          return;
        }
        try {
          let summaries: Awaited<ReturnType<typeof runner>> = [];
          if (!hasExplicitProfile && principal.allowedProfiles !== "*") {
            for (const allowedProf of principal.allowedProfiles) {
              summaries.push(...(await runner(allowedProf)));
            }
          } else {
            summaries = await runner(hasExplicitProfile ? profile : undefined);
          }
          res.writeHead(200, { "Content-Type": "application/json" }).end(
            JSON.stringify({
              summaries,
              mode: liveMode ? "live" : "full",
              profile: hasExplicitProfile ? profile : principal.allowedProfiles === "*" ? "all" : principal.allowedProfiles.join(","),
            }),
          );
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
    const mcpPrincipal = authenticateRequest(req, authToken, webGoogleAuth, accessControl, signingSecret, pathToken);
    if (!mcpPrincipal) {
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

    const mcpCtx = createScopedToolContext(ctx, mcpPrincipal);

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
      } else {
        reqProfile = defaultProfileForPrincipal(mcpPrincipal);
      }
      if (!reqProfile || canAccessProfile(mcpPrincipal, reqProfile)) {
        const googleSync = mcpCtx.reader.syncStates(reqProfile).find((s) => s.source === "google-health");
        const ageMs = googleSync ? Date.now() - Date.parse(googleSync.lastSyncAt) : Infinity;
        if (ageMs > 60_000) {
          try {
            await opts.onLiveSync(reqProfile);
          } catch (err) {
            log.warn("mcp on-demand live sync failed", { profile: reqProfile, error: safeErrorMessage(err) });
          }
        }
      }
    }

    const server = createMcpServer(mcpCtx, log);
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
