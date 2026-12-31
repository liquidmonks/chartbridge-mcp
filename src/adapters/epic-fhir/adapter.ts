/**
 * Epic SMART on FHIR R4 adapter: fetches only the resource types the user actually granted.
 */
import type { HealthDataAdapter, SyncResult, VisitNote } from "../types.js";
import { emptyRecords } from "../types.js";
import { sanitizeClinicalText } from "../../mcp/sanitize.js";
import { FhirHttpError, type FhirClient } from "./client.js";
import type * as F from "./fhir-types.js";
import {
  isVitalSignsObservation,
  mapAllergy,
  mapCondition,
  mapDocumentReference,
  mapImmunization,
  mapMedicationRequest,
  mapObservation,
  mapPatient,
  selectReadableBinaryAttachment,
} from "./mapper.js";
import { normalizeProfileId } from "../../profiles.js";
import { readableResources, type EpicResourceType } from "./scopes.js";

export interface EpicAdapterOptions {
  client: FhirClient;
  patientId: string;
  grantedScopes: string[];
  profile?: string;
  now?: () => Date;
  /** Maximum number of `Binary/{id}` visit note bodies to hydrate (newest first; default 400). */
  maxNoteBodies?: number;
  /** Max concurrent `GET Binary/{id}` requests during sync (default 6). */
  noteBodyConcurrency?: number;
}

export class EpicFhirAdapter implements HealthDataAdapter {
  readonly source = "epic-fhir" as const;
  readonly profile: string;

  constructor(private readonly opts: EpicAdapterOptions) {
    if (!/^[A-Za-z0-9\-.]{1,64}$/.test(opts.patientId)) throw new Error("Invalid patient FHIR id");
    this.profile = normalizeProfileId(opts.profile);
  }

  async fetchAll(): Promise<SyncResult> {
    const { client, patientId, grantedScopes } = this.opts;
    const fetchedAt = (this.opts.now?.() ?? new Date()).toISOString();
    const allowed = readableResources(grantedScopes);
    const records = emptyRecords();
    const warnings: string[] = [];

    const guarded = async <T>(type: EpicResourceType, fn: () => Promise<T>): Promise<T | undefined> => {
      if (!allowed.has(type)) {
        warnings.push(`Skipped ${type}: scope not granted`);
        return undefined;
      }
      try {
        return await fn();
      } catch (err) {
        if (err instanceof FhirHttpError && (err.status === 403 || err.status === 404)) {
          warnings.push(`Skipped ${type}: server returned HTTP ${err.status}`);
          return undefined;
        }
        throw err;
      }
    };

    const patient = await guarded("Patient", () => client.read<F.Patient>("Patient", patientId));
    if (patient) records.patient = mapPatient(patient, fetchedAt);

    const byPatient = { patient: patientId };

    const allergies = await guarded("AllergyIntolerance", () =>
      client.search<F.AllergyIntolerance>("AllergyIntolerance", byPatient),
    );
    records.allergies = (allergies ?? []).map((a) => mapAllergy(a, fetchedAt));

    const meds = await guarded("MedicationRequest", () =>
      client.search<F.MedicationRequest>("MedicationRequest", byPatient),
    );
    records.medications = (meds ?? []).map((m) => mapMedicationRequest(m, fetchedAt));

    const conditions = await guarded("Condition", () => client.search<F.Condition>("Condition", byPatient));
    records.conditions = (conditions ?? []).map((c) => mapCondition(c, fetchedAt));

    const imms = await guarded("Immunization", () => client.search<F.Immunization>("Immunization", byPatient));
    records.immunizations = (imms ?? []).map((i) => mapImmunization(i, fetchedAt));

    const obs = await guarded("Observation", () =>
      client.search<F.Observation>("Observation", { ...byPatient, category: "vital-signs" }),
    );
    records.vitals = (obs ?? [])
      .filter(isVitalSignsObservation)
      .map((o) => mapObservation(o, fetchedAt))
      .filter((v): v is NonNullable<typeof v> => Boolean(v));

    const docs = await guarded("DocumentReference", () =>
      client.search<F.DocumentReference>("DocumentReference", { ...byPatient, category: "clinical-note" }),
    );
    const rawDocs = docs ?? [];
    records.notes = rawDocs.map((d) => mapDocumentReference(d, fetchedAt));
    await this.hydrateBinaryNoteBodies(rawDocs, records.notes, allowed, warnings);

    return { source: this.source, profile: this.profile, records, grantedScopes, warnings };
  }

  private async hydrateBinaryNoteBodies(
    rawDocs: F.DocumentReference[],
    notes: VisitNote[],
    allowed: Set<EpicResourceType>,
    warnings: string[],
  ): Promise<void> {
    const maxNoteBodies = Math.max(0, this.opts.maxNoteBodies ?? 400);
    const concurrency = Math.max(1, Math.min(16, this.opts.noteBodyConcurrency ?? 6));
    if (maxNoteBodies === 0 || rawDocs.length === 0) return;

    const candidates: Array<{ note: VisitNote; url: string }> = [];
    for (let i = 0; i < rawDocs.length; i++) {
      const note = notes[i]!;
      if (note.text) continue;
      const att = selectReadableBinaryAttachment(rawDocs[i]!);
      if (!att?.url) continue;
      if (!this.opts.client.resolveBinaryUrl(att.url)) continue;
      candidates.push({ note, url: att.url });
    }
    if (candidates.length === 0) return;

    if (!allowed.has("Binary")) {
      warnings.push("Skipped Binary clinical note bodies: scope not granted");
      return;
    }

    // Prioritize newest visit notes first when capping total Binary fetches.
    candidates.sort((a, b) => (b.note.date ?? "").localeCompare(a.note.date ?? ""));
    const target = candidates.slice(0, maxNoteBodies);

    let cursor = 0;
    let forbiddenCount = 0;
    let notFoundCount = 0;
    let succeededCount = 0;
    let circuitBroken403 = false;

    const worker = async (): Promise<void> => {
      while (!circuitBroken403) {
        const idx = cursor++;
        if (idx >= target.length) return;
        const item = target[idx]!;
        try {
          const bin = await this.opts.client.readBinary(item.url);
          if (bin?.rawText) {
            const cleaned = sanitizeClinicalText(bin.rawText);
            if (cleaned) {
              item.note.text = cleaned;
              if (bin.contentType) item.note.contentType = bin.contentType;
              succeededCount++;
            }
          }
        } catch (err) {
          if (err instanceof FhirHttpError && err.status === 403) {
            forbiddenCount++;
            // Circuit-break early if Binary.Read is universally denied (0 successes after 3 attempts).
            if (succeededCount === 0 && forbiddenCount >= 3) {
              circuitBroken403 = true;
            }
            continue;
          }
          if (err instanceof FhirHttpError && err.status === 404) {
            notFoundCount++;
            continue;
          }
          throw err;
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, target.length) }, () => worker()));

    if (circuitBroken403 || (succeededCount === 0 && forbiddenCount > 0)) {
      warnings.push("Skipped Binary clinical note bodies: server returned HTTP 403");
    } else if (forbiddenCount > 0 || notFoundCount > 0) {
      const skipped = forbiddenCount + notFoundCount;
      warnings.push(`Skipped ${skipped} Binary clinical note attachment(s) (HTTP 403/404)`);
    }
  }
}
