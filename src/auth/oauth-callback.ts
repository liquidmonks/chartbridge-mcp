/**
 * Ephemeral loopback redirect listener for the OAuth Authorization Code flow.
 *
 * - Binds only to 127.0.0.1 / ::1 / localhost (refuses anything else).
 * - Accepts exactly one request on the configured path, validates `state` in constant time,
 *   then shuts down. Times out after `timeoutMs` (default 5 minutes).
 * - The authorization code is returned to the caller and never logged.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { statesMatch } from "./pkce.js";

export interface LoopbackRedirect {
  host: string;
  port: number;
  path: string;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function parseLoopbackRedirectUri(redirectUri: string): LoopbackRedirect {
  const url = new URL(redirectUri);
  if (url.protocol !== "http:") {
    throw new Error("Redirect URI must use http:// on a loopback interface (e.g. http://127.0.0.1:4123/callback)");
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(`Redirect URI host must be loopback (127.0.0.1); got "${url.hostname}"`);
  }
  if (!url.port) throw new Error("Redirect URI must include an explicit port");
  const host = url.hostname === "localhost" ? "127.0.0.1" : url.hostname.replace(/^\[|\]$/g, "");
  return { host, port: Number(url.port), path: url.pathname || "/" };
}

export interface CallbackResult {
  code: string;
}

export interface CallbackListener {
  /** Resolves with the authorization code once a valid redirect arrives. */
  result: Promise<CallbackResult>;
  /** The bound port (useful when port 0 was requested in tests). */
  port: number;
  close: () => Promise<void>;
}

const PAGE = (title: string, body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>` +
  `<body style="font-family:system-ui;max-width:40rem;margin:4rem auto"><h1>${title}</h1><p>${body}</p></body></html>`;

export async function startCallbackListener(
  redirectUri: string,
  expectedState: string,
  opts: { timeoutMs?: number; portOverride?: number } = {},
): Promise<CallbackListener> {
  const { host, port, path } = parseLoopbackRedirectUri(redirectUri);
  const timeoutMs = opts.timeoutMs ?? 5 * 60_000;

  let resolveResult!: (r: CallbackResult) => void;
  let rejectResult!: (e: Error) => void;
  const result = new Promise<CallbackResult>((res, rej) => {
    resolveResult = res;
    rejectResult = rej;
  });
  // Prevent unhandled-rejection noise if the caller only awaits `close()`.
  result.catch(() => undefined);

  let settled = false;
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${host}`);
    if (req.method !== "GET" || url.pathname !== path) {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
      return;
    }
    if (settled) {
      res.writeHead(410, { "Content-Type": "text/plain" }).end("This login link has already been used.");
      return;
    }
    const error = url.searchParams.get("error");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");

    if (!statesMatch(expectedState, state)) {
      res.writeHead(400).end(PAGE("Login failed", "State mismatch. Please restart the login from the terminal."));
      finish(new Error("OAuth state mismatch (possible CSRF); login aborted"));
      return;
    }
    if (error) {
      res.writeHead(400).end(PAGE("Login cancelled", "Authorization was not granted. You can close this tab."));
      finish(new Error(`Authorization server returned error: ${error.replace(/[^a-z_]/gi, "")}`));
      return;
    }
    if (!code) {
      res.writeHead(400).end(PAGE("Login failed", "No authorization code was returned."));
      finish(new Error("Authorization response missing code"));
      return;
    }
    res.writeHead(200).end(PAGE("ChartBridge MCP connected", "You can close this tab and return to your terminal."));
    finish(undefined, { code });
  });

  const timer = setTimeout(() => finish(new Error("Timed out waiting for OAuth redirect")), timeoutMs);
  timer.unref();

  function finish(err?: Error, value?: CallbackResult) {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (err) rejectResult(err);
    else resolveResult(value!);
    // Close after the response flushes.
    setImmediate(() => server.close());
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.portOverride ?? port, host, () => resolve());
  });

  return {
    result,
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise<void>((resolve) => {
        if (!settled) finish(new Error("Callback listener closed"));
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}
