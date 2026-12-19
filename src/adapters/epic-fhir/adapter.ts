/**
 * Epic SMART on FHIR R4 adapter: fetches only the resource types the user actually granted.
 */
import type { HealthDataAdapter, SyncResult } from "../types.js";
import { emptyRecords } from "../types.js";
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
} from "./mapper.js";
import { readableResources, type EpicResourceType } from "./scopes.js";

export interface EpicAdapterOptions {
  client: FhirClient;
  patientId: string;
  grantedScopes: string[];
  now?: () => Date;
}

export class EpicFhirAdapter implements HealthDataAdapter {
  readonly source = "epic-fhir" as const;

  constructor(private readonly opts: EpicAdapterOptions) {
    if (!/^[A-Za-z0-9\-.]{1,64}$/.test(opts.patientId)) throw new Error("Invalid patient FHIR id");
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
    records.notes = (docs ?? []).map((d) => mapDocumentReference(d, fetchedAt));

    return { source: this.source, records, grantedScopes, warnings };
  }
}
