/**
 * Shared test helpers: fixture loading and a routing mock `fetch` that never touches the
 * network. Unknown URLs fail loudly so accidental outbound calls are caught.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

export function fixture<T = unknown>(path: string): T {
  return JSON.parse(readFileSync(join(root, path), "utf8")) as T;
}

export const FHIR_BASE = "https://fhir.example.test/api/FHIR/R4";
export const TEST_NOW = new Date("2026-12-15T12:00:00Z");

export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export type Route = (url: URL, init: RequestInit) => { status?: number; json: unknown } | undefined;

export function mockFetch(routes: Route[]) {
  const calls: RecordedCall[] = [];
  const impl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    calls.push({ url: url.toString(), method: init.method ?? "GET", headers, body: init.body as string | undefined });
    for (const route of routes) {
      const hit = route(url, init);
      if (hit) {
        return new Response(JSON.stringify(hit.json), {
          status: hit.status ?? 200,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    throw new Error(`Unexpected outbound request in test: ${init.method ?? "GET"} ${url.toString()}`);
  }) as typeof fetch;
  return { fetch: impl, calls };
}

/** Routes a synthetic Epic FHIR server backed by the fixtures directory. */
export function epicRoutes(): Route[] {
  const bundles: Record<string, string> = {
    AllergyIntolerance: "epic/allergy-intolerance-bundle.json",
    MedicationRequest: "epic/medication-request-bundle.json",
    Condition: "epic/condition-bundle.json",
    Immunization: "epic/immunization-bundle.json",
    Observation: "epic/observation-vitals-bundle.json",
    DocumentReference: "epic/document-reference-bundle.json",
  };
  return [
    (url) =>
      url.pathname.endsWith("/.well-known/smart-configuration")
        ? { json: fixture("epic/smart-configuration.json") }
        : undefined,
    (url) =>
      url.pathname === "/api/FHIR/R4/Patient/synthetic-patient-001" ? { json: fixture("epic/patient.json") } : undefined,
    (url) => {
      const type = url.pathname.replace("/api/FHIR/R4/", "");
      return bundles[type] ? { json: fixture(bundles[type]!) } : undefined;
    },
  ];
}
