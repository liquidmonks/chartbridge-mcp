/**
 * Read-only FHIR R4 HTTP client.
 *
 * - Issues GET requests only (there is no code path for POST/PUT/PATCH/DELETE).
 * - Follows Bundle `next` links only when they stay on the configured FHIR base origin+path.
 * - Caps pagination to avoid runaway loops.
 * - Never logs response bodies.
 */
import type { FetchLike } from "../../auth/oauth.js";
import { decodeAttachmentData } from "../../mcp/sanitize.js";
import { assertSecureUrl } from "./discovery.js";
import type { Binary, Bundle, Resource } from "./fhir-types.js";

const BINARY_ID_RE = /^([A-Za-z0-9\-.]{1,128})$/;

export class FhirHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly resourceType?: string,
  ) {
    super(message);
    this.name = "FhirHttpError";
  }
}

export interface FhirClientOptions {
  baseUrl: string;
  getAccessToken: () => Promise<string>;
  fetchImpl?: FetchLike;
  maxPages?: number;
  timeoutMs?: number;
}

export class FhirClient {
  private readonly base: URL;
  private readonly basePath: string;
  private readonly fetchImpl: FetchLike;
  private readonly maxPages: number;
  private readonly timeoutMs: number;

  constructor(private readonly opts: FhirClientOptions) {
    this.base = assertSecureUrl(opts.baseUrl, "FHIR base URL");
    this.basePath = this.base.pathname.endsWith("/") ? this.base.pathname : `${this.base.pathname}/`;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.maxPages = opts.maxPages ?? 20;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  resourceUrl(path: string, params?: Record<string, string>): string {
    const url = new URL(`${this.basePath}${path.replace(/^\//, "")}`, this.base.origin);
    for (const [k, v] of Object.entries(params ?? {})) url.searchParams.set(k, v);
    return url.toString();
  }

  /** Ensures a server-supplied URL (e.g. a `next` link) stays within the configured FHIR base. */
  isWithinBase(raw: string): boolean {
    try {
      const u = new URL(raw);
      return u.origin === this.base.origin && u.pathname.startsWith(this.basePath);
    } catch {
      return false;
    }
  }

  /**
   * Resolve a DocumentReference attachment URL (`"Binary/<id>"` or `"{fhirBase}/Binary/<id>"`)
   * strictly within the configured FHIR base origin+path. Returns `undefined` for off-origin
   * or non-Binary URLs so Bearer tokens are never sent elsewhere.
   */
  resolveBinaryUrl(raw: string): string | undefined {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const relMatch = /^\/?Binary\/([^/?#]+)$/.exec(trimmed);
    if (relMatch) {
      const id = relMatch[1]!;
      return BINARY_ID_RE.test(id) ? this.resourceUrl(`Binary/${encodeURIComponent(id)}`) : undefined;
    }
    if (!this.isWithinBase(trimmed)) return undefined;
    try {
      const u = new URL(trimmed);
      if (u.search || u.hash) return undefined;
      const rel = u.pathname.slice(this.basePath.length);
      const absMatch = /^Binary\/([^/?#]+)$/.exec(rel);
      if (!absMatch || !BINARY_ID_RE.test(absMatch[1]!)) return undefined;
      return this.resourceUrl(`Binary/${encodeURIComponent(absMatch[1]!)}`);
    } catch {
      return undefined;
    }
  }

  private async get<T>(url: string, resourceType?: string): Promise<T> {
    const token = await this.opts.getAccessToken();
    const res = await this.fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/fhir+json", Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new FhirHttpError(
        `FHIR request for ${resourceType ?? "resource"} failed (HTTP ${res.status})`,
        res.status,
        resourceType,
      );
    }
    return (await res.json()) as T;
  }

  async read<T extends Resource>(resourceType: string, id: string): Promise<T> {
    if (!/^[A-Za-z0-9\-.]{1,64}$/.test(id)) throw new Error("Invalid FHIR resource id");
    return this.get<T>(this.resourceUrl(`${resourceType}/${encodeURIComponent(id)}`), resourceType);
  }

  /**
   * Read a same-base FHIR R4 `Binary` clinical note attachment, handling both standard
   * `{ resourceType: "Binary", contentType, data }` JSON envelopes and direct text/HTML bodies.
   */
  async readBinary(rawUrl: string): Promise<{ contentType?: string; rawText: string } | undefined> {
    const target = this.resolveBinaryUrl(rawUrl);
    if (!target) return undefined;
    const token = await this.opts.getAccessToken();
    const res = await this.fetchImpl(target, {
      method: "GET",
      headers: { Accept: "application/fhir+json", Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new FhirHttpError(`FHIR request for Binary failed (HTTP ${res.status})`, res.status, "Binary");
    }
    const headerType = (res.headers.get("content-type") ?? "").trim();
    const bodyText = await res.text();
    if (headerType.toLowerCase().includes("json") || bodyText.trimStart().startsWith("{")) {
      try {
        const parsed = JSON.parse(bodyText) as Partial<Binary>;
        if (parsed && parsed.resourceType === "Binary") {
          const b64 = typeof parsed.data === "string" ? parsed.data : typeof parsed.content === "string" ? parsed.content : undefined;
          if (!b64) return undefined;
          return { contentType: parsed.contentType ?? (headerType || undefined), rawText: decodeAttachmentData(b64) };
        }
      } catch {
        // Fall through to raw text check if non-JSON content happened to start with `{` (e.g. RTF `{\rtf1`).
      }
    }
    const lowerType = headerType.toLowerCase();
    if (
      lowerType.startsWith("text/") ||
      lowerType.includes("xhtml") ||
      lowerType.includes("xml") ||
      lowerType.includes("rtf") ||
      bodyText.trimStart().startsWith("{\\rtf")
    ) {
      return { contentType: headerType || undefined, rawText: bodyText };
    }
    return undefined;
  }

  /** Search and follow pagination, returning all matched resources of the requested type. */
  async search<T extends Resource>(resourceType: string, params: Record<string, string>): Promise<T[]> {
    const results: T[] = [];
    let url: string | undefined = this.resourceUrl(resourceType, params);
    let pages = 0;
    while (url && pages < this.maxPages) {
      const bundle: Bundle<T> = await this.get<Bundle<T>>(url, resourceType);
      if (bundle.resourceType !== "Bundle") {
        throw new FhirHttpError(`Expected a Bundle for ${resourceType} search`, 502, resourceType);
      }
      for (const entry of bundle.entry ?? []) {
        // Skip OperationOutcome / included resources; keep only matches of the requested type.
        if (entry.resource?.resourceType === resourceType && entry.search?.mode !== "outcome") {
          results.push(entry.resource);
        }
      }
      const next = bundle.link?.find((l) => l.relation === "next")?.url;
      url = next && this.isWithinBase(next) ? next : undefined;
      pages++;
    }
    return results;
  }
}
