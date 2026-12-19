/**
 * Redacted, stderr-only logger.
 *
 * stdout is reserved for the MCP stdio JSON-RPC stream, so every diagnostic goes to
 * stderr. Messages and metadata pass through `redact()` so OAuth tokens, authorization
 * codes, PKCE verifiers, and bearer headers are never printed. Callers must never pass
 * raw FHIR payloads or PHI to the logger; redaction is a safety net, not a licence.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEYS =
  /^(access_token|refresh_token|id_token|token|code|code_verifier|client_secret|authorization|password|secret|state|patient|vault_key|privateKeyPem|private_key|dynamicClient)$/i;

const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  // Authorization: Bearer <token>
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [REDACTED]"],
  // PEM private keys (Epic dynamic-client device key)
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  // JWT-shaped strings
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, "[REDACTED_JWT]"],
  // key=value pairs in query strings / form bodies
  [
    /\b(access_token|refresh_token|id_token|code|code_verifier|code_challenge|client_secret|state)=([^&\s"']+)/gi,
    "$1=[REDACTED]",
  ],
  // "key": "value" in JSON-ish strings
  [
    /"(access_token|refresh_token|id_token|code|code_verifier|client_secret|state|patient)"\s*:\s*"[^"]*"/gi,
    '"$1":"[REDACTED]"',
  ],
];

export function redact(input: string): string {
  let out = input;
  for (const [pattern, replacement] of REDACTION_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[TRUNCATED]";
  if (typeof value === "string") return redact(value);
  if (value instanceof Error) return redact(`${value.name}: ${value.message}`);
  if (Array.isArray(value)) return value.map((v) => redactValue(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.test(k) ? "[REDACTED]" : redactValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export function createLogger(
  level: LogLevel = (process.env.CHARTBRIDGE_LOG_LEVEL as LogLevel | undefined) ?? "info",
  sink: (line: string) => void = (line) => process.stderr.write(line + "\n"),
): Logger {
  const min = LEVEL_ORDER[level] ?? LEVEL_ORDER.info;
  const emit = (lvl: LogLevel, msg: string, meta?: Record<string, unknown>) => {
    if (LEVEL_ORDER[lvl] < min) return;
    const record: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level: lvl,
      msg: redact(msg),
    };
    if (meta) record.meta = redactValue(meta);
    sink(JSON.stringify(record));
  };
  return {
    debug: (m, meta) => emit("debug", m, meta),
    info: (m, meta) => emit("info", m, meta),
    warn: (m, meta) => emit("warn", m, meta),
    error: (m, meta) => emit("error", m, meta),
  };
}

export const logger: Logger = createLogger();
