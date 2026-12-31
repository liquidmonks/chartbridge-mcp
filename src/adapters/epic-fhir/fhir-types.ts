/**
 * Minimal FHIR R4 type definitions covering only the fields ChartBridge reads.
 * (Kept in-repo to avoid a large external type dependency.)
 */

export interface Coding {
  system?: string;
  code?: string;
  display?: string;
}

export interface CodeableConcept {
  coding?: Coding[];
  text?: string;
}

export interface Reference {
  reference?: string;
  display?: string;
}

export interface Period {
  start?: string;
  end?: string;
}

export interface Quantity {
  value?: number;
  unit?: string;
  system?: string;
  code?: string;
}

export interface HumanName {
  use?: string;
  text?: string;
  family?: string;
  given?: string[];
}

export interface Resource {
  resourceType: string;
  id?: string;
  meta?: { lastUpdated?: string };
}

export interface Patient extends Resource {
  resourceType: "Patient";
  name?: HumanName[];
  birthDate?: string;
  gender?: string;
}

export interface Dosage {
  text?: string;
  timing?: { code?: CodeableConcept; repeat?: { frequency?: number; period?: number; periodUnit?: string } };
  route?: CodeableConcept;
  doseAndRate?: Array<{ doseQuantity?: Quantity }>;
}

export interface MedicationRequest extends Resource {
  resourceType: "MedicationRequest";
  status?: string;
  intent?: string;
  medicationCodeableConcept?: CodeableConcept;
  medicationReference?: Reference;
  authoredOn?: string;
  requester?: Reference;
  dosageInstruction?: Dosage[];
}

export interface Condition extends Resource {
  resourceType: "Condition";
  clinicalStatus?: CodeableConcept;
  verificationStatus?: CodeableConcept;
  category?: CodeableConcept[];
  code?: CodeableConcept;
  onsetDateTime?: string;
  onsetPeriod?: Period;
  recordedDate?: string;
}

export interface Immunization extends Resource {
  resourceType: "Immunization";
  status?: string;
  vaccineCode?: CodeableConcept;
  occurrenceDateTime?: string;
  occurrenceString?: string;
  lotNumber?: string;
  expirationDate?: string;
}

export interface ObservationComponent {
  code?: CodeableConcept;
  valueQuantity?: Quantity;
}

export interface Observation extends Resource {
  resourceType: "Observation";
  status?: string;
  category?: CodeableConcept[];
  code?: CodeableConcept;
  effectiveDateTime?: string;
  effectivePeriod?: Period;
  issued?: string;
  valueQuantity?: Quantity;
  valueString?: string;
  component?: ObservationComponent[];
}

export interface AllergyIntolerance extends Resource {
  resourceType: "AllergyIntolerance";
  clinicalStatus?: CodeableConcept;
  verificationStatus?: CodeableConcept;
  criticality?: string;
  code?: CodeableConcept;
  recordedDate?: string;
  reaction?: Array<{ manifestation?: CodeableConcept[]; description?: string }>;
}

export interface Attachment {
  contentType?: string;
  data?: string;
  url?: string;
  title?: string;
}

export interface DocumentReference extends Resource {
  resourceType: "DocumentReference";
  status?: string;
  type?: CodeableConcept;
  category?: CodeableConcept[];
  date?: string;
  author?: Reference[];
  description?: string;
  content?: Array<{ attachment?: Attachment }>;
  context?: { period?: Period };
}

export interface Binary extends Resource {
  resourceType: "Binary";
  contentType?: string;
  data?: string;
  content?: string;
}

export interface BundleEntry<T extends Resource = Resource> {
  fullUrl?: string;
  resource?: T;
  search?: { mode?: string };
}

export interface Bundle<T extends Resource = Resource> extends Resource {
  resourceType: "Bundle";
  type?: string;
  total?: number;
  link?: Array<{ relation: string; url: string }>;
  entry?: BundleEntry<T>[];
}

export interface OperationOutcome extends Resource {
  resourceType: "OperationOutcome";
}
