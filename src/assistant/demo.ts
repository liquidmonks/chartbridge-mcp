/**
 * Isolated, zero-PHI synthetic demo sandbox (`/demo` and `/api/demo/*`).
 *
 * Uses an in-memory SQLite `HealthCache` populated exclusively with synthetic multi-profile
 * family records so external reviewers / automated QA agents (e.g. Gizmo) can exercise the
 * full ChartBridge UI and Marlow floating mascot without touching real patient caches,
 * OAuth vaults, or external LLM billing.
 */
import { emptyRecords, type Vital } from "../adapters/types.js";
import type { ToolContext } from "../mcp/tools.js";
import type { ProfileDefinition } from "../profiles.js";
import { HealthCache } from "../storage/db.js";

export const DEMO_PROFILES: readonly ProfileDefinition[] = [
  { id: "default", label: "Alex (Demo)", isDefault: true },
  { id: "maya", label: "Maya (Demo)", isDefault: false },
  { id: "claire", label: "Claire (Demo)", isDefault: false },
] as const;

export function createSyntheticDemoContext(nowFn: () => Date = () => new Date()): {
  ctx: ToolContext;
  close: () => void;
} {
  const cache = new HealthCache({ path: ":memory:", encrypt: false, ttlHours: 0 });
  const now = nowFn();
  const isoAt = now.toISOString();

  const makeWearableVitals = (
    prefix: string,
    opts: { baseSleepMin: number; baseEff: number; baseSteps: number; baseRhr: number; device: string },
  ): Vital[] => {
    const vitals: Vital[] = [];
    for (let d = 0; d < 14; d++) {
      const dayMs = now.getTime() - d * 86_400_000;
      const wake = new Date(dayMs);
      wake.setUTCHours(12, 30, 0, 0);
      const sleepMin = opts.baseSleepMin + ((d % 5) - 2) * 14;
      const bed = new Date(wake.getTime() - (sleepMin + 32) * 60_000);
      const deep = Math.round(sleepMin * 0.19);
      const rem = Math.round(sleepMin * 0.23);
      const light = sleepMin - deep - rem;
      vitals.push({
        id: `${prefix}:sleep:${d}`,
        type: "sleep",
        label: "Sleep",
        value: sleepMin,
        unit: "min",
        effectiveDate: bed.toISOString(),
        effectiveEnd: wake.toISOString(),
        codes: [],
        details: {
          bedtime: bed.toISOString(),
          wakeTime: wake.toISOString(),
          minutesAsleep: sleepMin,
          minutesAwake: 32,
          minutesInBed: sleepMin + 32,
          minutesInSleepPeriod: sleepMin + 32,
          sleepEfficiencyPercent: opts.baseEff + ((d % 3) - 1),
          restorativeMinutes: deep + rem,
          restorativePercent: Math.round(((deep + rem) / sleepMin) * 100),
          restorativeSleepPercent: Math.round(((deep + rem) / sleepMin) * 100),
          timeToFirstDeepOrRemMinutes: 36 + (d % 4) * 5,
          minutesToFallAsleep: 14 + (d % 5),
          fullAwakeningsCount: 1 + (d % 2),
          shortAwakeningsCount: 12 + (d % 6),
          shortAwakeningsMinutes: 14,
          stageMinutes: { deep, rem, light, awake: 32 },
          stages: [
            {
              type: "AWAKE",
              startTime: new Date(bed.getTime() + 140 * 60_000).toISOString(),
              endTime: new Date(bed.getTime() + 158 * 60_000).toISOString(),
              minutes: 18,
            },
            ...(d % 2 === 1
              ? [
                  {
                    type: "AWAKE",
                    startTime: new Date(wake.getTime() - 75 * 60_000).toISOString(),
                    endTime: new Date(wake.getTime() - 61 * 60_000).toISOString(),
                    minutes: 14,
                  },
                ]
              : []),
          ],
          sourceDevice: opts.device,
        },
        attribution: { source: "google-health", sourceRef: `sleep/${prefix}-${d}`, fetchedAt: isoAt },
      });

      const noon = new Date(dayMs);
      noon.setUTCHours(17, 0, 0, 0);
      vitals.push({
        id: `${prefix}:steps:${d}`,
        type: "steps",
        label: "Steps",
        value: opts.baseSteps + ((d * 670) % 2800),
        unit: "steps",
        effectiveDate: noon.toISOString(),
        codes: [],
        details: { sourceDevice: opts.device },
        attribution: { source: "google-health", sourceRef: `steps/${prefix}-${d}`, fetchedAt: isoAt },
      });
      vitals.push({
        id: `${prefix}:active:${d}`,
        type: "active-minutes",
        label: "Active minutes",
        value: 26 + ((d * 9) % 28),
        unit: "min",
        effectiveDate: noon.toISOString(),
        codes: [],
        attribution: { source: "google-health", sourceRef: `active/${prefix}-${d}`, fetchedAt: isoAt },
      });
      vitals.push({
        id: `${prefix}:calories:${d}`,
        type: "calories",
        label: "Total calories",
        value: 2140 + ((d * 85) % 340),
        unit: "calories",
        effectiveDate: noon.toISOString(),
        codes: [],
        attribution: { source: "google-health", sourceRef: `calories/${prefix}-${d}`, fetchedAt: isoAt },
      });
      vitals.push({
        id: `${prefix}:distance:${d}`,
        type: "distance",
        label: "Distance",
        value: Math.round((3.8 + ((d * 0.45) % 2.1)) * 100) / 100,
        unit: "miles",
        effectiveDate: noon.toISOString(),
        codes: [],
        attribution: { source: "google-health", sourceRef: `distance/${prefix}-${d}`, fetchedAt: isoAt },
      });
      vitals.push({
        id: `${prefix}:rhr:${d}`,
        type: "resting-heart-rate",
        label: "Resting heart rate",
        value: opts.baseRhr + ((d % 3) - 1),
        unit: "beats/min",
        effectiveDate: noon.toISOString(),
        codes: [],
        attribution: { source: "google-health", sourceRef: `rhr/${prefix}-${d}`, fetchedAt: isoAt },
      });
      if (d % 3 === 0) {
        vitals.push({
          id: `${prefix}:workout:${d}`,
          type: "exercise",
          label: d % 6 === 0 ? "Outdoor Run" : "Brisk Walk",
          value: d % 6 === 0 ? 38 : 32,
          unit: "min",
          effectiveDate: noon.toISOString(),
          codes: [],
          details: {
            caloriesKcal: d % 6 === 0 ? 310 : 185,
            distanceMiles: d % 6 === 0 ? 3.12 : 1.84,
            steps: d % 6 === 0 ? 5240 : 3680,
            avgHeartRate: d % 6 === 0 ? 136 : 112,
            maxHeartRate: d % 6 === 0 ? 161 : 128,
            averageHeartRateBpm: d % 6 === 0 ? 136 : 112,
            maxHeartRateBpm: d % 6 === 0 ? 161 : 128,
            sourceDevice: opts.device,
          },
          attribution: { source: "google-health", sourceRef: `exercise/${prefix}-${d}`, fetchedAt: isoAt },
        });
      }
    }
    // Intraday HR samples for today
    for (let h = 0; h < 12; h++) {
      const t = new Date(now.getTime() - h * 1800_000);
      vitals.push({
        id: `${prefix}:hr:${h}`,
        type: "heart-rate",
        label: "Heart rate",
        value: opts.baseRhr + 12 + ((h * 5) % 22),
        unit: "bpm",
        effectiveDate: t.toISOString(),
        codes: [],
        details: { sourceDevice: opts.device },
        attribution: { source: "google-health", sourceRef: `hr/${prefix}-${h}`, fetchedAt: isoAt },
      });
    }
    return vitals;
  };

  // Profile 1: Alex (Demo) — Epic + Google Health
  const alexEpic = emptyRecords();
  alexEpic.patient = {
    id: "demo-pat-alex",
    name: "Alex Synthetic Demo",
    birthDate: "1984-05-14",
    gender: "male",
    attribution: { source: "epic-fhir", sourceRef: "Patient/demo-pat-alex", fetchedAt: isoAt },
  };
  alexEpic.allergies = [
    {
      id: "demo-allergy-1",
      substance: "Penicillin (Synthetic Demo)",
      codes: [],
      clinicalStatus: "active",
      criticality: "low",
      reactions: ["Mild rash"],
      recordedDate: "2021-04-10",
      attribution: { source: "epic-fhir", sourceRef: "AllergyIntolerance/demo-1", fetchedAt: isoAt },
    },
  ];
  alexEpic.medications = [
    {
      id: "demo-med-1",
      name: "Lisinopril 10 mg tablet (Synthetic)",
      codes: [],
      status: "active",
      dose: "10 mg",
      frequency: "Once daily",
      route: "Oral",
      prescriber: "Dr. Jordan Rivera (Demo)",
      authoredOn: "2026-06-15",
      attribution: { source: "epic-fhir", sourceRef: "MedicationRequest/demo-med-1", fetchedAt: isoAt },
    },
    {
      id: "demo-med-2",
      name: "Vitamin D3 2000 IU capsule (Synthetic)",
      codes: [],
      status: "active",
      dose: "2000 IU",
      frequency: "Daily",
      route: "Oral",
      prescriber: "Dr. Jordan Rivera (Demo)",
      authoredOn: "2026-09-01",
      attribution: { source: "epic-fhir", sourceRef: "MedicationRequest/demo-med-2", fetchedAt: isoAt },
    },
  ];
  alexEpic.conditions = [
    {
      id: "demo-cond-1",
      display: "Essential hypertension, well controlled (Synthetic)",
      codes: [],
      clinicalStatus: "active",
      onsetDate: "2024-03-12",
      attribution: { source: "epic-fhir", sourceRef: "Condition/demo-cond-1", fetchedAt: isoAt },
    },
  ];
  alexEpic.vitals = [
    {
      id: "demo-vital-bp",
      type: "blood-pressure",
      label: "Blood pressure",
      components: [
        { label: "Systolic blood pressure", value: 122, unit: "mmHg" },
        { label: "Diastolic blood pressure", value: 76, unit: "mmHg" },
      ],
      effectiveDate: "2026-11-18T15:05:00Z",
      codes: [],
      attribution: { source: "epic-fhir", sourceRef: "Observation/demo-bp", fetchedAt: isoAt },
    },
    {
      id: "demo-vital-wt",
      type: "weight",
      label: "Body weight",
      value: 76.4,
      unit: "kg",
      effectiveDate: "2026-11-18T15:05:00Z",
      codes: [],
      attribution: { source: "epic-fhir", sourceRef: "Observation/demo-wt", fetchedAt: isoAt },
    },
    {
      id: "demo-vital-ht",
      type: "height",
      label: "Body height",
      value: 177.8,
      unit: "cm",
      effectiveDate: "2026-11-18T15:05:00Z",
      codes: [],
      attribution: { source: "epic-fhir", sourceRef: "Observation/demo-ht", fetchedAt: isoAt },
    },
    {
      id: "demo-vital-temp",
      type: "body-temperature",
      label: "Body temperature",
      value: 37.0,
      unit: "Cel",
      effectiveDate: "2026-11-18T15:05:00Z",
      codes: [],
      attribution: { source: "epic-fhir", sourceRef: "Observation/demo-temp", fetchedAt: isoAt },
    },
  ];
  alexEpic.notes = [
    {
      id: "demo-note-1",
      title: "Annual Preventive Visit (Synthetic Demo)",
      date: "2026-11-18T15:00:00Z",
      authors: ["Dr. Jordan Rivera (Demo)"],
      type: "Progress note",
      text: "SYNTHETIC DEMO RECORD: Home blood pressure and wearable resting heart rate remain steady. Sleep consistency improved over autumn. Continue current regimen and routine aerobic exercise.",
      contentType: "text/plain",
      attribution: { source: "epic-fhir", sourceRef: "DocumentReference/demo-note-1", fetchedAt: isoAt },
    },
  ];
  cache.replaceSource({ source: "epic-fhir", profile: "default", records: alexEpic, grantedScopes: [], warnings: [] }, "default");

  const alexGoogle = emptyRecords();
  alexGoogle.vitals = makeWearableVitals("alex", {
    baseSleepMin: 446,
    baseEff: 89,
    baseSteps: 8400,
    baseRhr: 59,
    device: "Pixel Watch 4 (Demo)",
  });
  cache.replaceSource({ source: "google-health", profile: "default", records: alexGoogle, grantedScopes: [], warnings: [] }, "default");

  // Profile 2: Maya (Demo) — Epic + Google Health
  const mayaEpic = emptyRecords();
  mayaEpic.patient = {
    id: "demo-pat-maya",
    name: "Maya Synthetic Demo",
    birthDate: "2004-08-24",
    gender: "female",
    attribution: { source: "epic-fhir", sourceRef: "Patient/demo-pat-maya", fetchedAt: isoAt },
  };
  mayaEpic.medications = [
    {
      id: "demo-maya-med-1",
      name: "Cetirizine 10 mg tablet (Synthetic)",
      codes: [],
      status: "active",
      dose: "10 mg",
      frequency: "As needed for seasonal pollen",
      route: "Oral",
      authoredOn: "2026-04-20",
      attribution: { source: "epic-fhir", sourceRef: "MedicationRequest/demo-maya-1", fetchedAt: isoAt },
    },
  ];
  mayaEpic.conditions = [
    {
      id: "demo-maya-cond-1",
      display: "Seasonal allergic rhinitis (Synthetic)",
      codes: [],
      clinicalStatus: "active",
      onsetDate: "2023-05-01",
      attribution: { source: "epic-fhir", sourceRef: "Condition/demo-maya-1", fetchedAt: isoAt },
    },
  ];
  mayaEpic.notes = [
    {
      id: "demo-maya-note-1",
      title: "Wellness Checkup (Synthetic Demo)",
      date: "2026-10-08T14:30:00Z",
      authors: ["Dr. Samira Patel (Demo)"],
      type: "Office Visit",
      text: "SYNTHETIC DEMO RECORD: Active runner with strong recovery metrics; immunizations up to date.",
      contentType: "text/plain",
      attribution: { source: "epic-fhir", sourceRef: "DocumentReference/demo-maya-note-1", fetchedAt: isoAt },
    },
  ];
  cache.replaceSource({ source: "epic-fhir", profile: "maya", records: mayaEpic, grantedScopes: [], warnings: [] }, "maya");

  const mayaGoogle = emptyRecords();
  mayaGoogle.vitals = makeWearableVitals("maya", {
    baseSleepMin: 472,
    baseEff: 92,
    baseSteps: 10250,
    baseRhr: 55,
    device: "Pixel Watch 2 (Demo)",
  });
  cache.replaceSource({ source: "google-health", profile: "maya", records: mayaGoogle, grantedScopes: [], warnings: [] }, "maya");

  // Profile 3: Claire (Demo) — LiveWell clinical chart only
  const claireEpic = emptyRecords();
  claireEpic.patient = {
    id: "demo-pat-claire",
    name: "Claire Synthetic Demo",
    birthDate: "1986-02-19",
    gender: "female",
    attribution: { source: "epic-fhir", sourceRef: "Patient/demo-pat-claire", fetchedAt: isoAt },
  };
  claireEpic.medications = [
    {
      id: "demo-claire-med-1",
      name: "Levothyroxine 50 mcg tablet (Synthetic)",
      codes: [],
      status: "active",
      dose: "50 mcg",
      frequency: "Every morning",
      route: "Oral",
      authoredOn: "2026-07-12",
      attribution: { source: "epic-fhir", sourceRef: "MedicationRequest/demo-claire-1", fetchedAt: isoAt },
    },
  ];
  claireEpic.allergies = [
    {
      id: "demo-claire-allergy-1",
      substance: "Sulfonamides (Synthetic Demo)",
      codes: [],
      clinicalStatus: "active",
      criticality: "low",
      reactions: ["Hives"],
      recordedDate: "2019-08-14",
      attribution: { source: "epic-fhir", sourceRef: "AllergyIntolerance/demo-claire-1", fetchedAt: isoAt },
    },
  ];
  claireEpic.conditions = [
    {
      id: "demo-claire-cond-1",
      display: "Hypothyroidism, stable on replacement (Synthetic)",
      codes: [],
      clinicalStatus: "active",
      onsetDate: "2022-11-04",
      attribution: { source: "epic-fhir", sourceRef: "Condition/demo-claire-1", fetchedAt: isoAt },
    },
  ];
  claireEpic.immunizations = [
    {
      id: "demo-claire-imm-1",
      vaccine: "Influenza, seasonal quadrivalent (Synthetic)",
      status: "completed",
      occurrenceDate: "2026-10-14",
      attribution: { source: "epic-fhir", sourceRef: "Immunization/demo-claire-1", fetchedAt: isoAt },
    },
  ];
  claireEpic.notes = [
    {
      id: "demo-claire-note-1",
      title: "Endocrinology Follow-Up (Synthetic Demo)",
      date: "2026-11-03T16:00:00Z",
      authors: ["Dr. Elena Brooks (Demo)"],
      type: "Follow-up visit",
      text: "SYNTHETIC DEMO RECORD: Thyroid labs in target range; continue current morning dose and recheck in 12 months.",
      contentType: "text/plain",
      attribution: { source: "epic-fhir", sourceRef: "DocumentReference/demo-claire-note-1", fetchedAt: isoAt },
    },
  ];
  cache.replaceSource({ source: "epic-fhir", profile: "claire", records: claireEpic, grantedScopes: [], warnings: [] }, "claire");

  return {
    ctx: { reader: cache, profiles: DEMO_PROFILES, now: nowFn },
    close: () => cache.close(),
  };
}
