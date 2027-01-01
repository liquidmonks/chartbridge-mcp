import { describe, expect, it } from "vitest";
import { discoverSmartConfiguration, smartConfigurationUrl } from "../src/adapters/epic-fhir/discovery.js";
import { FhirClient } from "../src/adapters/epic-fhir/client.js";
import { EpicFhirAdapter } from "../src/adapters/epic-fhir/adapter.js";
import {
  formatFrequency,
  humanizeMedicationFrequency,
  mapDocumentReference,
  mapMedicationRequest,
  mapObservation,
} from "../src/adapters/epic-fhir/mapper.js";
import { EPIC_READ_SCOPES } from "../src/adapters/epic-fhir/scopes.js";
import type * as F from "../src/adapters/epic-fhir/fhir-types.js";
import { epicRoutes, FHIR_BASE, fixture, mockFetch, TEST_NOW } from "./helpers.js";

const token = async () => "synthetic-access-token";

describe("SMART discovery", () => {
  it("builds the well-known URL under the FHIR base path", () => {
    expect(smartConfigurationUrl(FHIR_BASE)).toBe(`${FHIR_BASE}/.well-known/smart-configuration`);
    expect(smartConfigurationUrl(`${FHIR_BASE}/`)).toBe(`${FHIR_BASE}/.well-known/smart-configuration`);
  });

  it("loads endpoints from the synthetic discovery document", async () => {
    const { fetch } = mockFetch(epicRoutes());
    const cfg = await discoverSmartConfiguration(FHIR_BASE, fetch);
    expect(cfg.authorization_endpoint).toBe("https://fhir.example.test/oauth2/authorize");
    expect(cfg.token_endpoint).toBe("https://fhir.example.test/oauth2/token");
  });

  it("requires https and S256 support", async () => {
    await expect(discoverSmartConfiguration("http://fhir.example.test/R4")).rejects.toThrow(/https/);
    const { fetch } = mockFetch([
      () => ({
        json: {
          authorization_endpoint: "https://a.example.test/auth",
          token_endpoint: "https://a.example.test/token",
          code_challenge_methods_supported: ["plain"],
        },
      }),
    ]);
    await expect(discoverSmartConfiguration(FHIR_BASE, fetch)).rejects.toThrow(/S256/);
  });
});

describe("FhirClient", () => {
  it("sends GET with bearer token and FHIR accept header only", async () => {
    const { fetch, calls } = mockFetch(epicRoutes());
    const client = new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: fetch });
    await client.search("Condition", { patient: "synthetic-patient-001" });
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.headers.authorization).toBe("Bearer synthetic-access-token");
    expect(calls[0]!.headers.accept).toBe("application/fhir+json");
    expect(calls[0]!.url).toContain("patient=synthetic-patient-001");
  });

  it("follows same-base next links and ignores off-origin ones", async () => {
    const page = (id: string, next?: string): F.Bundle => ({
      resourceType: "Bundle",
      link: next ? [{ relation: "next", url: next }] : [],
      entry: [{ resource: { resourceType: "Condition", id } }],
    });
    const { fetch, calls } = mockFetch([
      (url) => (url.searchParams.get("page") === "2" ? { json: page("c2", "https://evil.example.test/steal?page=3") } : undefined),
      (url) => (url.pathname.endsWith("/Condition") ? { json: page("c1", `${FHIR_BASE}/Condition?page=2`) } : undefined),
    ]);
    const client = new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: fetch });
    const res = await client.search<F.Condition>("Condition", { patient: "p" });
    expect(res.map((r) => r.id)).toEqual(["c1", "c2"]);
    expect(calls.every((c) => c.url.startsWith(FHIR_BASE))).toBe(true);
  });

  it("caps pagination", async () => {
    const { fetch, calls } = mockFetch([
      () => ({ json: { resourceType: "Bundle", link: [{ relation: "next", url: `${FHIR_BASE}/Condition?loop=1` }], entry: [] } }),
    ]);
    const client = new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: fetch, maxPages: 3 });
    await client.search("Condition", {});
    expect(calls).toHaveLength(3);
  });

  it("rejects suspicious resource ids", async () => {
    const client = new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: mockFetch([]).fetch });
    await expect(client.read("Patient", "../Binary/x")).rejects.toThrow(/Invalid/);
  });
});

describe("FHIR mappers", () => {
  const at = TEST_NOW.toISOString();

  it("maps MedicationRequest dose/frequency/prescriber into natural English", () => {
    const b = fixture<F.Bundle<F.MedicationRequest>>("epic/medication-request-bundle.json");
    const m = mapMedicationRequest(b.entry![0]!.resource!, at);
    expect(m).toMatchObject({
      name: "Lisinopril 10 mg tablet",
      status: "active",
      dose: "1 tablet",
      route: "Oral",
      prescriber: "Dr. Example Clinician (synthetic)",
    });
    expect(m.frequency).toBe("Once daily");
    expect(m.attribution).toEqual({ source: "epic-fhir", sourceRef: "MedicationRequest/syn-med-1", fetchedAt: at });

    expect(formatFrequency({ timing: { repeat: { frequency: 2, period: 1, periodUnit: "d" } } })).toBe("Twice daily");
    expect(formatFrequency({ timing: { repeat: { frequency: 3, period: 1, periodUnit: "d" } } })).toBe("3 times daily");
    expect(formatFrequency({ timing: { repeat: { frequency: 1, period: 8, periodUnit: "h" } } })).toBe("Every 8 hours");
    expect(formatFrequency({ timing: { repeat: { frequency: 1, period: 1, periodUnit: "wk" } } })).toBe("Once weekly");
    expect(formatFrequency({ timing: { repeat: { frequency: 1, period: 2, periodUnit: "wk" } } })).toBe("Every 2 weeks");
    expect(humanizeMedicationFrequency("1 time(s) per d")).toBe("Once daily");
    expect(humanizeMedicationFrequency("2 time(s) per wk")).toBe("Twice weekly");
    expect(humanizeMedicationFrequency("1 time(s) per 8 h")).toBe("Every 8 hours");
  });

  it("maps blood pressure components via LOINC", () => {
    const b = fixture<F.Bundle<F.Observation>>("epic/observation-vitals-bundle.json");
    const bp = mapObservation(b.entry![0]!.resource!, at)!;
    expect(bp.type).toBe("blood-pressure");
    expect(bp.components).toEqual([
      { label: "Systolic blood pressure", value: 122, unit: "mmHg" },
      { label: "Diastolic blood pressure", value: 78, unit: "mmHg" },
    ]);
  });

  it("decodes and sanitizes note attachments (strips scripts/HTML)", () => {
    const b = fixture<F.Bundle<F.DocumentReference>>("epic/document-reference-bundle.json");
    const plain = mapDocumentReference(b.entry![0]!.resource!, at);
    expect(plain.text).toContain("SYNTHETIC TEST DATA");
    const html = mapDocumentReference(b.entry![1]!.resource!, at);
    expect(html.text).toContain("Immunizations reviewed & up to date.");
    expect(html.text).not.toMatch(/<|alert|script/);
  });
});

describe("EpicFhirAdapter", () => {
  it("fetches and normalizes all granted resources from synthetic fixtures", async () => {
    const { fetch, calls } = mockFetch(epicRoutes());
    const client = new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: fetch });
    const adapter = new EpicFhirAdapter({
      client,
      patientId: "synthetic-patient-001",
      grantedScopes: [...EPIC_READ_SCOPES],
      now: () => TEST_NOW,
    });
    const { records, warnings } = await adapter.fetchAll();
    expect(warnings).toEqual([]);
    expect(records.patient?.name).toBe("Alex Synthetic Fixture");
    expect(records.allergies).toHaveLength(1);
    expect(records.medications).toHaveLength(2); // OperationOutcome skipped
    expect(records.conditions).toHaveLength(2);
    expect(records.immunizations[0]?.cvxCode).toBe("158");
    expect(records.vitals).toHaveLength(3); // lab Observation filtered out
    expect(records.notes).toHaveLength(2);
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("skips resources whose scopes were not granted", async () => {
    const { fetch, calls } = mockFetch(epicRoutes());
    const client = new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: fetch });
    const adapter = new EpicFhirAdapter({ client, patientId: "synthetic-patient-001", grantedScopes: ["patient/Patient.read"] });
    const { records, warnings } = await adapter.fetchAll();
    expect(records.patient).toBeDefined();
    expect(records.medications).toEqual([]);
    expect(warnings.some((w) => w.includes("MedicationRequest"))).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("degrades gracefully on HTTP 403 for a resource", async () => {
    const { fetch } = mockFetch([
      (url) => (url.pathname.endsWith("/DocumentReference") ? { status: 403, json: { resourceType: "OperationOutcome" } } : undefined),
      ...epicRoutes(),
    ]);
    const client = new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: fetch });
    const adapter = new EpicFhirAdapter({ client, patientId: "synthetic-patient-001", grantedScopes: [...EPIC_READ_SCOPES] });
    const { records, warnings } = await adapter.fetchAll();
    expect(records.notes).toEqual([]);
    expect(warnings).toContain("Skipped DocumentReference: server returned HTTP 403");
  });

  it("hydrates Binary/{id} clinical note bodies (preferring text/html over text/rtf) and blocks off-origin URLs", async () => {
    const htmlBody = "<html><body><h3>Office Visit</h3><script>evil()</script><p>SYNTHETIC NOTE: Continue current plan &amp; recheck in 3 months.</p></body></html>";
    const rtfBody = "{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\f0\\fs24 SYNTHETIC RTF NOTE\\par Follow up as needed.}";
    const docBundle: F.Bundle<F.DocumentReference> = {
      resourceType: "Bundle",
      type: "searchset",
      entry: [
        {
          resource: {
            resourceType: "DocumentReference",
            id: "bin-doc-html",
            date: "2026-12-20T15:00:00Z",
            description: "Primary Care Follow-Up",
            author: [{ display: "Dr. Synthetic One" }],
            content: [
              { attachment: { contentType: "text/rtf", url: "Binary/syn-rtf-unused" } },
              { attachment: { contentType: "text/html", url: "Binary/syn-html-1" } },
            ],
          },
        },
        {
          resource: {
            resourceType: "DocumentReference",
            id: "bin-doc-rtf",
            date: "2026-11-10T10:00:00Z",
            description: "Specialty Consult",
            content: [{ attachment: { contentType: "text/rtf", url: `${FHIR_BASE}/Binary/syn-rtf-2` } }],
          },
        },
        {
          resource: {
            resourceType: "DocumentReference",
            id: "bin-doc-off-origin",
            date: "2026-10-01T10:00:00Z",
            description: "Untrusted URL Note",
            content: [{ attachment: { contentType: "text/html", url: "https://evil.example.test/api/FHIR/R4/Binary/steal" } }],
          },
        },
      ],
    };

    const { fetch, calls } = mockFetch([
      (url) => (url.pathname.endsWith("/DocumentReference") ? { json: docBundle } : undefined),
      (url) =>
        url.pathname === "/api/FHIR/R4/Binary/syn-html-1"
          ? {
              json: {
                resourceType: "Binary",
                id: "syn-html-1",
                contentType: "text/html",
                data: Buffer.from(htmlBody, "utf8").toString("base64"),
              },
            }
          : undefined,
      (url) =>
        url.pathname === "/api/FHIR/R4/Binary/syn-rtf-2"
          ? {
              json: {
                resourceType: "Binary",
                id: "syn-rtf-2",
                contentType: "text/rtf",
                data: Buffer.from(rtfBody, "utf8").toString("base64"),
              },
            }
          : undefined,
      ...epicRoutes(),
    ]);

    const client = new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: fetch });
    expect(client.resolveBinaryUrl("https://evil.example.test/api/FHIR/R4/Binary/steal")).toBeUndefined();
    expect(client.resolveBinaryUrl("Binary/../Patient/1")).toBeUndefined();
    expect(client.resolveBinaryUrl("Patient/1")).toBeUndefined();

    const adapter = new EpicFhirAdapter({ client, patientId: "synthetic-patient-001", grantedScopes: [...EPIC_READ_SCOPES] });
    const { records, warnings } = await adapter.fetchAll();
    expect(warnings).toEqual([]);
    expect(records.notes).toHaveLength(3);
    expect(records.notes[0]?.text).toContain("Continue current plan & recheck in 3 months.");
    expect(records.notes[0]?.text).not.toMatch(/evil|script|</);
    expect(records.notes[1]?.text).toContain("SYNTHETIC RTF NOTE");
    expect(records.notes[1]?.text).toContain("Follow up as needed.");
    expect(records.notes[2]?.text).toBeUndefined();
    expect(calls.some((c) => c.url.includes("syn-rtf-unused"))).toBe(false);
    expect(calls.every((c) => c.url.startsWith(FHIR_BASE))).toBe(true);
  });

  it("keeps note headers intact and warns once when patient/Binary.read is missing or returns 403", async () => {
    const docBundle: F.Bundle<F.DocumentReference> = {
      resourceType: "Bundle",
      type: "searchset",
      entry: Array.from({ length: 6 }, (_, i) => ({
        resource: {
          resourceType: "DocumentReference",
          id: `bin-403-${i}`,
          date: `2026-12-0${i + 1}T12:00:00Z`,
          description: `Visit ${i + 1}`,
          content: [{ attachment: { contentType: "text/html", url: `Binary/b-${i}` } }],
        },
      })),
    };

    // Case 1: scope missing -> 0 Binary calls, all 6 note headers retained.
    const scopesWithoutBinary = EPIC_READ_SCOPES.filter((s) => s !== "patient/Binary.read");
    const m1 = mockFetch([
      (url) => (url.pathname.endsWith("/DocumentReference") ? { json: docBundle } : undefined),
      ...epicRoutes(),
    ]);
    const a1 = new EpicFhirAdapter({
      client: new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: m1.fetch }),
      patientId: "synthetic-patient-001",
      grantedScopes: [...scopesWithoutBinary],
    });
    const r1 = await a1.fetchAll();
    expect(r1.records.notes).toHaveLength(6);
    expect(r1.warnings).toContain("Skipped Binary clinical note bodies: scope not granted");
    expect(m1.calls.some((c) => c.url.includes("/Binary/"))).toBe(false);

    // Case 2: scope present but server returns 403 -> circuit-breaks early without failing sync.
    const m2 = mockFetch([
      (url) => (url.pathname.endsWith("/DocumentReference") ? { json: docBundle } : undefined),
      (url) => (url.pathname.includes("/Binary/") ? { status: 403, json: { resourceType: "OperationOutcome" } } : undefined),
      ...epicRoutes(),
    ]);
    const a2 = new EpicFhirAdapter({
      client: new FhirClient({ baseUrl: FHIR_BASE, getAccessToken: token, fetchImpl: m2.fetch }),
      patientId: "synthetic-patient-001",
      grantedScopes: [...EPIC_READ_SCOPES],
      noteBodyConcurrency: 1,
    });
    const r2 = await a2.fetchAll();
    expect(r2.records.notes).toHaveLength(6);
    expect(r2.warnings).toContain("Skipped Binary clinical note bodies: server returned HTTP 403");
    expect(m2.calls.filter((c) => c.url.includes("/Binary/"))).toHaveLength(3);
  });
});
