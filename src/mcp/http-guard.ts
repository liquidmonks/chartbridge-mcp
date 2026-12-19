/**
 * Loopback enforcement and DNS-rebinding protection for the optional HTTP transport.
 */
import type { Logger } from "../logger.js";

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export function isLoopbackHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return LOOPBACK.has(h) || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/** Throws unless the bind host is loopback, or the user explicitly overrode (with a warning). */
export function assertBindHostAllowed(host: string, allowNonLoopback: boolean, log?: Logger): void {
  if (isLoopbackHost(host)) return;
  if (!allowNonLoopback) {
    throw new Error(
      `Refusing to bind HTTP transport to non-loopback host "${host}". ` +
        "ChartBridge serves health data and must stay on 127.0.0.1. " +
        "Pass --allow-non-loopback only if you fully understand the risk.",
    );
  }
  log?.warn("HTTP transport bound to a NON-LOOPBACK interface by explicit override. Health data may be reachable from your network.", {
    host,
  });
}

export function allowedHostHeaders(port: number): string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];
}

export function allowedOrigins(port: number): string[] {
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`];
}

/** Host header must name a loopback host on our port (defeats DNS rebinding). */
export function isAllowedHostHeader(hostHeader: string | undefined, port: number, extra: string[] = []): boolean {
  if (!hostHeader) return false;
  return [...allowedHostHeaders(port), ...extra].includes(hostHeader.toLowerCase());
}

/** Browsers send Origin on cross-site requests; non-browser MCP clients usually omit it. */
export function isAllowedOrigin(origin: string | undefined, port: number, extra: string[] = []): boolean {
  if (origin === undefined) return true;
  return [...allowedOrigins(port), ...extra].includes(origin.toLowerCase());
}
