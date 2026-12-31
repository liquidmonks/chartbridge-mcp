/**
 * Minimal SMART on FHIR scopes for a patient-facing standalone launch (read-only).
 */
export const EPIC_READ_SCOPES = [
  "patient/Patient.read",
  "patient/Condition.read",
  "patient/MedicationRequest.read",
  "patient/Observation.read",
  "patient/AllergyIntolerance.read",
  "patient/Immunization.read",
  "patient/DocumentReference.read",
  "patient/Binary.read",
] as const;

/** Launch-context and session scopes requested alongside the read scopes. */
export const EPIC_CONTEXT_SCOPES = ["openid", "fhirUser", "launch/patient"] as const;

/** Optional: enables refresh tokens if the Epic app registration allows it. */
export const EPIC_OFFLINE_SCOPE = "offline_access";

export function epicRequestedScopes(includeOfflineAccess = true): string[] {
  return [...EPIC_CONTEXT_SCOPES, ...EPIC_READ_SCOPES, ...(includeOfflineAccess ? [EPIC_OFFLINE_SCOPE] : [])];
}

/** Returns true if the scope string is a SMART read scope (v1 or v2 syntax), never write. */
export function isReadOnlyScope(scope: string): boolean {
  if (!scope.includes("/")) return true; // openid, fhirUser, offline_access
  if (scope === "launch/patient") return true;
  return /\.(read|r|rs|s)$/.test(scope);
}

export type EpicResourceType =
  | "Patient"
  | "Condition"
  | "MedicationRequest"
  | "Observation"
  | "AllergyIntolerance"
  | "Immunization"
  | "DocumentReference"
  | "Binary";

/** Map a granted scope list to the resource types we are allowed to read. */
export function readableResources(granted: readonly string[]): Set<EpicResourceType> {
  const out = new Set<EpicResourceType>();
  for (const s of granted) {
    const m = /^(?:patient|user)\/([A-Za-z*]+)\.(?:read|r|rs|s|\*)$/.exec(s);
    if (!m) continue;
    const res = m[1];
    if (res === "*") {
      for (const sc of EPIC_READ_SCOPES) out.add(sc.split("/")[1]!.split(".")[0] as EpicResourceType);
    } else {
      out.add(res as EpicResourceType);
    }
  }
  return out;
}
