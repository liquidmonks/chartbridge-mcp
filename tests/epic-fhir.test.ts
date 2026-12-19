import { describe, expect, it } from "vitest";
import { discoverSmartConfiguration, smartConfigurationUrl } from "../src/adapters/epic-fhir/discovery.js";
import { FhirClient } from "../src/adapters/epic-fhir/client.js";
import { EpicFhirAdapter } from "../src/adapters/epic-fhir/adapter.js";
import { mapDocumentReference, mapMedicationRequest, mapObservation } from "../src/adapters/epic-fhir/mapper.js";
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

  it("maps MedicationRequest dose/frequency/prescriber", () => {
    const b = fixture<F.Bundle<F.MedicationRequest>>("epic/medication-request-bundle.json");
    const m = mapMedicationRequest(b.entry![0]!.resource!, at);
    expect(m).toMatchObject({
      name: "Lisinopril 10 mg tablet",
      status: "active",
      dose: "1 tablet",
      route: "Oral",
      prescriber: "Dr. Example Clinician (synthetic)",
    });
    expect(m.frequency).toMatch(/1 time\(s\) per d/);
    expect(m.attribution).toEqual({ source: "epic-fhir", sourceRef: "MedicationRequest/syn-med-1", fetchedAt: at });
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
});
