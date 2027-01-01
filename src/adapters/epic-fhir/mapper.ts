/**
 * US Core / FHIR R4 resources -> normalized ChartBridge records.
 */
import type {
  Allergy,
  CodedValue,
  Condition,
  Immunization,
  Medication,
  PatientDemographics,
  SourceAttribution,
  VisitNote,
  Vital,
  VitalComponent,
  VitalType,
} from "../types.js";
import { decodeAttachmentData, sanitizeClinicalText } from "../../mcp/sanitize.js";
import { normalizeVitalToEnglishUnits } from "../../units-and-prose.js";
import type * as F from "./fhir-types.js";

const LOINC = "http://loinc.org";
const CVX = "http://hl7.org/fhir/sid/cvx";

/** LOINC codes for US Core vital signs. */
const LOINC_VITALS: Record<string, { type: VitalType; label: string }> = {
  "8867-4": { type: "heart-rate", label: "Heart rate" },
  "85354-9": { type: "blood-pressure", label: "Blood pressure" },
  "8480-6": { type: "blood-pressure", label: "Systolic blood pressure" },
  "8462-4": { type: "blood-pressure", label: "Diastolic blood pressure" },
  "59408-5": { type: "spo2", label: "Oxygen saturation (pulse oximetry)" },
  "2708-6": { type: "spo2", label: "Oxygen saturation" },
  "29463-7": { type: "weight", label: "Body weight" },
  "8302-2": { type: "height", label: "Body height" },
  "39156-5": { type: "bmi", label: "Body mass index" },
  "8310-5": { type: "body-temperature", label: "Body temperature" },
  "9279-1": { type: "respiratory-rate", label: "Respiratory rate" },
};

function attribution(resource: F.Resource, fetchedAt: string): SourceAttribution {
  return { source: "epic-fhir", sourceRef: `${resource.resourceType}/${resource.id ?? "unknown"}`, fetchedAt };
}

export function codings(cc?: F.CodeableConcept): CodedValue[] {
  return (cc?.coding ?? []).map((c) => ({ system: c.system, code: c.code, display: c.display }));
}

export function conceptText(cc?: F.CodeableConcept): string | undefined {
  return cc?.text ?? cc?.coding?.find((c) => c.display)?.display ?? cc?.coding?.[0]?.code;
}

function statusCode(cc?: F.CodeableConcept): string | undefined {
  return cc?.coding?.[0]?.code ?? cc?.text;
}

export function formatHumanName(names?: F.HumanName[]): string | undefined {
  const n = names?.find((x) => x.use === "official") ?? names?.[0];
  if (!n) return undefined;
  if (n.text) return n.text;
  return [...(n.given ?? []), n.family].filter(Boolean).join(" ") || undefined;
}

export function mapPatient(p: F.Patient, fetchedAt: string): PatientDemographics {
  return {
    id: p.id ?? "unknown",
    name: formatHumanName(p.name),
    birthDate: p.birthDate,
    gender: p.gender,
    attribution: attribution(p, fetchedAt),
  };
}

export function mapAllergy(a: F.AllergyIntolerance, fetchedAt: string): Allergy {
  return {
    id: a.id ?? "unknown",
    substance: conceptText(a.code) ?? "Unknown substance",
    codes: codings(a.code),
    clinicalStatus: statusCode(a.clinicalStatus),
    verificationStatus: statusCode(a.verificationStatus),
    criticality: a.criticality,
    reactions: (a.reaction ?? []).flatMap((r) =>
      (r.manifestation ?? []).map((m) => conceptText(m)).filter((x): x is string => Boolean(x)),
    ),
    recordedDate: a.recordedDate,
    attribution: attribution(a, fetchedAt),
  };
}

function formatDose(d?: F.Dosage): string | undefined {
  const q = d?.doseAndRate?.[0]?.doseQuantity;
  if (q?.value !== undefined) return `${q.value}${q.unit ? ` ${q.unit}` : ""}`;
  return undefined;
}

const UCUM_PERIOD_UNITS: Record<string, { singular: string; plural: string; adverb?: string }> = {
  s: { singular: "second", plural: "seconds" },
  sec: { singular: "second", plural: "seconds" },
  min: { singular: "minute", plural: "minutes" },
  h: { singular: "hour", plural: "hours", adverb: "hourly" },
  hr: { singular: "hour", plural: "hours", adverb: "hourly" },
  d: { singular: "day", plural: "days", adverb: "daily" },
  day: { singular: "day", plural: "days", adverb: "daily" },
  wk: { singular: "week", plural: "weeks", adverb: "weekly" },
  mo: { singular: "month", plural: "months", adverb: "monthly" },
  a: { singular: "year", plural: "years", adverb: "yearly" },
  yr: { singular: "year", plural: "years", adverb: "yearly" },
};

function formatRepeatSchedule(frequency: number, period: number, rawUnit: string): string {
  const unitKey = rawUnit.trim().toLowerCase();
  const unit = UCUM_PERIOD_UNITS[unitKey] ?? {
    singular: rawUnit.trim(),
    plural: `${rawUnit.trim()}s`,
  };
  if (period === 1) {
    if (frequency === 1) {
      if (unit.adverb === "hourly") return "Every hour";
      if (unit.adverb) return `Once ${unit.adverb}`;
      return `Once per ${unit.singular}`;
    }
    if (frequency === 2 && unit.adverb && unit.adverb !== "hourly") {
      return `Twice ${unit.adverb}`;
    }
    if (unit.adverb && unit.adverb !== "hourly") {
      return `${frequency} times ${unit.adverb}`;
    }
    return `${frequency} times per ${unit.singular}`;
  }
  if (frequency === 1) {
    return `Every ${period} ${unit.plural}`;
  }
  return `${frequency} times every ${period} ${unit.plural}`;
}

/** Normalize legacy cached `"1 time(s) per d"` strings into natural English without requiring a re-sync. */
export function humanizeMedicationFrequency(freq?: string): string | undefined {
  if (!freq) return freq;
  const trimmed = freq.trim();
  const legacyMatch = /^(\d+)\s+time\(s\)\s+per\s+(?:(\d+(?:\.\d+)?)\s+)?([a-zA-Z]+)$/.exec(trimmed);
  if (!legacyMatch) return trimmed;
  const count = Number(legacyMatch[1]);
  const period = legacyMatch[2] ? Number(legacyMatch[2]) : 1;
  const unit = legacyMatch[3]!;
  if (!Number.isFinite(count) || !Number.isFinite(period) || count <= 0 || period <= 0) return trimmed;
  return formatRepeatSchedule(count, period, unit);
}

export function formatFrequency(d?: F.Dosage): string | undefined {
  const r = d?.timing?.repeat;
  if (r?.frequency && r.period && r.periodUnit) {
    return formatRepeatSchedule(r.frequency, r.period, r.periodUnit);
  }
  return humanizeMedicationFrequency(conceptText(d?.timing?.code) ?? d?.text);
}

export function mapMedicationRequest(m: F.MedicationRequest, fetchedAt: string): Medication {
  const dosage = m.dosageInstruction?.[0];
  return {
    id: m.id ?? "unknown",
    name: conceptText(m.medicationCodeableConcept) ?? m.medicationReference?.display ?? "Unknown medication",
    codes: codings(m.medicationCodeableConcept),
    status: m.status ?? "unknown",
    dose: formatDose(dosage),
    frequency: formatFrequency(dosage),
    route: conceptText(dosage?.route),
    prescriber: m.requester?.display,
    authoredOn: m.authoredOn,
    attribution: attribution(m, fetchedAt),
  };
}

export function mapCondition(c: F.Condition, fetchedAt: string): Condition {
  return {
    id: c.id ?? "unknown",
    display: conceptText(c.code) ?? "Unknown condition",
    codes: codings(c.code),
    clinicalStatus: statusCode(c.clinicalStatus),
    verificationStatus: statusCode(c.verificationStatus),
    onsetDate: c.onsetDateTime ?? c.onsetPeriod?.start,
    recordedDate: c.recordedDate,
    attribution: attribution(c, fetchedAt),
  };
}

export function mapImmunization(i: F.Immunization, fetchedAt: string): Immunization {
  return {
    id: i.id ?? "unknown",
    vaccine: conceptText(i.vaccineCode) ?? "Unknown vaccine",
    cvxCode: i.vaccineCode?.coding?.find((c) => c.system === CVX)?.code,
    status: i.status ?? "unknown",
    occurrenceDate: i.occurrenceDateTime ?? i.occurrenceString,
    lotNumber: i.lotNumber,
    expirationDate: i.expirationDate,
    attribution: attribution(i, fetchedAt),
  };
}

function vitalInfo(cc?: F.CodeableConcept): { type: VitalType; label: string } {
  for (const c of cc?.coding ?? []) {
    if (c.system === LOINC && c.code && LOINC_VITALS[c.code]) return LOINC_VITALS[c.code]!;
  }
  return { type: "other", label: conceptText(cc) ?? "Observation" };
}

export function isVitalSignsObservation(o: F.Observation): boolean {
  return (o.category ?? []).some((cat) => cat.coding?.some((c) => c.code === "vital-signs"));
}

export function mapObservation(o: F.Observation, fetchedAt: string): Vital | undefined {
  const effective = o.effectiveDateTime ?? o.effectivePeriod?.start ?? o.issued;
  if (!effective) return undefined;
  const info = vitalInfo(o.code);
  const components: VitalComponent[] = (o.component ?? [])
    .filter((c) => c.valueQuantity?.value !== undefined)
    .map((c) => ({
      label: vitalInfo(c.code).label,
      value: c.valueQuantity!.value!,
      unit: c.valueQuantity?.unit ?? c.valueQuantity?.code,
    }));
  return normalizeVitalToEnglishUnits({
    id: `epic:${o.id ?? "unknown"}`,
    type: info.type,
    label: info.label,
    value: o.valueQuantity?.value,
    unit: o.valueQuantity?.unit ?? o.valueQuantity?.code,
    components: components.length ? components : undefined,
    effectiveDate: effective,
    effectiveEnd: o.effectivePeriod?.end,
    codes: codings(o.code),
    attribution: attribution(o, fetchedAt),
  });
}

function attachmentTextPriority(contentType?: string): number {
  const ct = (contentType ?? "").toLowerCase().split(";")[0]!.trim();
  if (ct === "text/plain") return 1;
  if (ct === "text/html" || ct === "application/xhtml+xml") return 2;
  if (ct === "text/xml" || ct === "application/xml") return 3;
  if (ct === "text/rtf" || ct === "application/rtf") return 4;
  // Unknown/omitted contentType on a clinical note Binary link is still worth trying after explicit text types.
  if (ct === "") return 5;
  return 99;
}

/**
 * When a `DocumentReference` search bundle omits inline `attachment.data` (standard on Epic R4,
 * which links `Binary/{id}` attachments such as `text/html` + `text/rtf`), pick the best
 * human-readable attachment URL to fetch.
 */
export function selectReadableBinaryAttachment(d: F.DocumentReference): F.Attachment | undefined {
  const attachments = (d.content ?? []).map((c) => c.attachment).filter((a): a is F.Attachment => Boolean(a));
  if (attachments.some((a) => Boolean(a.data))) return undefined;
  const candidates = attachments
    .filter((a) => Boolean(a.url?.trim()) && attachmentTextPriority(a.contentType) < 99)
    .sort((a, b) => attachmentTextPriority(a.contentType) - attachmentTextPriority(b.contentType));
  return candidates[0];
}

export function mapDocumentReference(d: F.DocumentReference, fetchedAt: string): VisitNote {
  const attachments = (d.content ?? []).map((c) => c.attachment).filter((a): a is F.Attachment => Boolean(a));
  const inline =
    attachments.find((a) => a.data && a.contentType?.startsWith("text/plain")) ??
    attachments.find((a) => a.data && a.contentType?.startsWith("text/html")) ??
    attachments.find((a) => a.data);
  const preferredBinary = selectReadableBinaryAttachment(d);
  const text = inline?.data ? sanitizeClinicalText(decodeAttachmentData(inline.data)) : undefined;
  return {
    id: d.id ?? "unknown",
    title: d.description ?? conceptText(d.type) ?? attachments[0]?.title ?? "Clinical note",
    date: d.date ?? d.context?.period?.start,
    authors: (d.author ?? []).map((a) => a.display).filter((x): x is string => Boolean(x)),
    type: conceptText(d.type),
    text,
    contentType: inline?.contentType ?? preferredBinary?.contentType ?? attachments[0]?.contentType,
    attribution: attribution(d, fetchedAt),
  };
}
