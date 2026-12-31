/**
 * Sanitization and redaction for MCP tool output and error messages.
 */
import { redact } from "../logger.js";

const MAX_NOTE_CHARS = 20_000;

/** Strip basic RTF header groups and control words when a clinical note is RTF-encoded. */
function stripRtfMarkup(input: string): string {
  if (!/^\s*\{\\rtf/i.test(input)) return input;
  return input
    .replace(/\{\\\*?[^{}]*\}/g, " ")
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, " ")
    .replace(/\\(?:par|pard|line|row)\b\s?/gi, "\n")
    .replace(/\\tab\b\s?/gi, " ")
    .replace(/\\'[0-9a-f]{2}/gi, " ")
    .replace(/\\[a-z]+-?\d*\s?/gi, "")
    .replace(/[{}]/g, "");
}

/** Convert clinical note HTML/RTF-ish/plain content to safe plain text. */
export function sanitizeClinicalText(input: string, maxChars = MAX_NOTE_CHARS): string {
  let text = stripRtfMarkup(input)
    // Remove script/style blocks entirely.
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    // Line-break-ish tags -> newlines.
    .replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h[1-6])\s*\/?>/gi, "\n")
    // Strip remaining tags.
    .replace(/<[^>]+>/g, " ")
    // Decode a minimal set of entities.
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, "&")
    // Drop control characters except newline/tab.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n…[truncated]`;
  return text;
}

/** Decode a base64 FHIR Attachment.data payload as UTF-8. */
export function decodeAttachmentData(data: string): string {
  return Buffer.from(data, "base64").toString("utf8");
}

/**
 * Produce a safe, PHI-free error message for MCP clients. Only messages from known,
 * internally-authored error types are passed through (after redaction).
 */
export function safeErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const known = [
      "FhirHttpError",
      "OAuthError",
      "ZodError",
      "ToolInputError",
      "ProfileAccessDeniedError",
      "GoogleHealthError",
      "ReauthRequiredError",
      "PharmacyNotImplementedError",
    ];
    if (known.includes(err.name)) return redact(err.message).slice(0, 500);
  }
  return "Internal error while reading local health records. See stderr logs for redacted diagnostics.";
}

export class ToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolInputError";
  }
}
