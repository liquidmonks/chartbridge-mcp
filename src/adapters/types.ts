/**
 * Normalized, source-agnostic health record types. Every record carries source attribution
 * so MCP tool output can always say where a fact came from and when it was fetched.
 */

export type SourceId = "epic-fhir" | "google-health" | "pharmacy";

export interface SourceAttribution {
  source: SourceId;
  /** Resource reference in the source system, e.g. "MedicationRequest/abc123". */
  sourceRef: string;
  /** ISO-8601 timestamp of when ChartBridge fetched this record. */
  fetchedAt: string;
}

export interface CodedValue {
  system?: string;
  code?: string;
  display?: string;
}

export interface PatientDemographics {
  id: string;
  name?: string;
  birthDate?: string;
  gender?: string;
  attribution: SourceAttribution;
}

export interface Allergy {
  id: string;
  substance: string;
  codes: CodedValue[];
  clinicalStatus?: string;
  verificationStatus?: string;
  criticality?: string;
  reactions: string[];
  recordedDate?: string;
  attribution: SourceAttribution;
}

export type MedicationStatusFilter = "active" | "stopped" | "all";

export interface Medication {
  id: string;
  name: string;
  codes: CodedValue[];
  status: string;
  dose?: string;
  frequency?: string;
  route?: string;
  prescriber?: string;
  authoredOn?: string;
  attribution: SourceAttribution;
}

export interface Condition {
  id: string;
  display: string;
  codes: CodedValue[];
  clinicalStatus?: string;
  verificationStatus?: string;
  onsetDate?: string;
  recordedDate?: string;
  attribution: SourceAttribution;
}

export interface Immunization {
  id: string;
  vaccine: string;
  cvxCode?: string;
  status: string;
  occurrenceDate?: string;
  lotNumber?: string;
  expirationDate?: string;
  attribution: SourceAttribution;
}

export type VitalType =
  | "heart-rate"
  | "resting-heart-rate"
  | "blood-pressure"
  | "spo2"
  | "weight"
  | "height"
  | "bmi"
  | "body-fat"
  | "body-temperature"
  | "respiratory-rate"
  | "hrv"
  | "sleep"
  | "steps"
  | "distance"
  | "active-minutes"
  | "calories"
  | "floors"
  | "heart-rate-zone"
  | "exercise"
  | "other";

export interface VitalComponent {
  label: string;
  value: number;
  unit?: string;
}

export interface Vital {
  id: string;
  type: VitalType;
  label: string;
  value?: number;
  unit?: string;
  /** Multi-component vitals such as blood pressure (systolic/diastolic). */
  components?: VitalComponent[];
  /** Optional granular structured details (e.g. sleep stages/wake-up count, workout metricsSummary). */
  details?: Record<string, unknown>;
  effectiveDate: string;
  effectiveEnd?: string;
  codes: CodedValue[];
  attribution: SourceAttribution;
}

export interface VisitNote {
  id: string;
  title: string;
  date?: string;
  authors: string[];
  type?: string;
  /** Plain text after sanitization; may be undefined when only a Binary link was present. */
  text?: string;
  contentType?: string;
  attribution: SourceAttribution;
}

export interface NormalizedRecords {
  patient?: PatientDemographics;
  allergies: Allergy[];
  medications: Medication[];
  conditions: Condition[];
  immunizations: Immunization[];
  vitals: Vital[];
  notes: VisitNote[];
}

export function emptyRecords(): NormalizedRecords {
  return { allergies: [], medications: [], conditions: [], immunizations: [], vitals: [], notes: [] };
}

export interface SyncResult {
  source: SourceId;
  /** Profile id this sync belongs to (defaults to "default"). */
  profile?: string;
  records: NormalizedRecords;
  grantedScopes: string[];
  warnings: string[];
}

/** Contract every read-only data source adapter implements. */
export interface HealthDataAdapter {
  readonly source: SourceId;
  /** Profile id this adapter fetches for (defaults to "default"). */
  readonly profile?: string;
  /** Fetch and normalize everything the granted scopes allow. Must be read-only. */
  fetchAll(): Promise<SyncResult>;
}
