/**
 * Local-only SQLite cache (better-sqlite3) with optional AES-256-GCM encryption at rest and
 * TTL pruning. There is no network code in this module and no telemetry anywhere.
 */
import Database from "better-sqlite3";
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openFromString, sealToString } from "../security/aes-gcm.js";
import { ensurePrivateDir } from "../security/vault-key.js";
import type {
  Allergy,
  Condition,
  Immunization,
  Medication,
  NormalizedRecords,
  PatientDemographics,
  SourceId,
  SyncResult,
  VisitNote,
  Vital,
} from "../adapters/types.js";
import { DEFAULT_PROFILE_ID, normalizeProfileId } from "../profiles.js";
import { emptyRecords } from "../adapters/types.js";
import { humanizeMedicationFrequency } from "../adapters/epic-fhir/mapper.js";
import { normalizeVitalToEnglishUnits } from "../units-and-prose.js";

export type RecordCategory = "patient" | "allergy" | "medication" | "condition" | "immunization" | "vital" | "note";

interface CategoryMap {
  patient: PatientDemographics;
  allergy: Allergy;
  medication: Medication;
  condition: Condition;
  immunization: Immunization;
  vital: Vital;
  note: VisitNote;
}

export interface SyncState {
  source: SourceId;
  profile: string;
  lastSyncAt: string;
  grantedScopes: string[];
  warnings: string[];
}

export interface HealthCacheOptions {
  /** File path, or ":memory:" for tests. */
  path: string;
  /** 32-byte key; required when `encrypt` is true. */
  key?: Buffer;
  encrypt?: boolean;
  ttlHours?: number;
  now?: () => number;
}

function loadSchema(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return readFileSync(`${here}/schema.sql`, "utf8");
}

export class HealthCache {
  private readonly db: Database.Database;
  private readonly encrypt: boolean;
  private readonly key?: Buffer;
  private readonly ttlMs: number;
  private readonly now: () => number;

  constructor(opts: HealthCacheOptions) {
    this.encrypt = opts.encrypt ?? true;
    if (this.encrypt && !opts.key) throw new Error("Cache encryption is enabled but no key was provided");
    this.key = opts.key;
    this.ttlMs = (opts.ttlHours ?? 24) * 3_600_000;
    this.now = opts.now ?? Date.now;

    const inMemory = opts.path === ":memory:";
    if (!inMemory) ensurePrivateDir(dirname(opts.path));
    const isNew = !inMemory && !existsSync(opts.path);
    this.db = new Database(opts.path);
    if (isNew) {
      try {
        chmodSync(opts.path, 0o600);
      } catch {
        // best effort on non-POSIX filesystems
      }
    }
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("secure_delete = ON");
    this.migrateToV2IfNeeded();
    this.db.exec(loadSchema());
    this.db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '2')").run();
  }

  /**
   * Atomically upgrade legacy v1 databases (without a `profile` column) to v2.
   * Existing rows are copied byte-for-byte into `profile = 'default'` so AES-GCM
   * ciphertexts remain valid without re-encryption.
   */
  private migrateToV2IfNeeded(): void {
    const recCols = this.db.pragma("table_info(records)") as Array<{ name: string }>;
    const needsRecMigrate = recCols.length > 0 && !recCols.some((c) => c.name === "profile");
    const syncCols = this.db.pragma("table_info(sync_state)") as Array<{ name: string }>;
    const needsSyncMigrate = syncCols.length > 0 && !syncCols.some((c) => c.name === "profile");
    if (!needsRecMigrate && !needsSyncMigrate) return;

    const tx = this.db.transaction(() => {
      if (needsRecMigrate) {
        this.db.exec(`
          CREATE TABLE records_v2 (
            profile     TEXT    NOT NULL DEFAULT 'default',
            id          TEXT    NOT NULL,
            source      TEXT    NOT NULL CHECK (source IN ('epic-fhir', 'google-health', 'pharmacy')),
            category    TEXT    NOT NULL CHECK (category IN ('patient', 'allergy', 'medication', 'condition', 'immunization', 'vital', 'note')),
            payload     TEXT    NOT NULL,
            encrypted   INTEGER NOT NULL DEFAULT 1 CHECK (encrypted IN (0, 1)),
            fetched_at  TEXT    NOT NULL,
            expires_at  INTEGER NOT NULL,
            PRIMARY KEY (profile, source, category, id)
          );
          INSERT INTO records_v2 (profile, id, source, category, payload, encrypted, fetched_at, expires_at)
          SELECT 'default', id, source, category, payload, encrypted, fetched_at, expires_at FROM records;
          DROP TABLE records;
          ALTER TABLE records_v2 RENAME TO records;
          CREATE INDEX IF NOT EXISTS idx_records_category         ON records (category);
          CREATE INDEX IF NOT EXISTS idx_records_profile_category ON records (profile, category);
          CREATE INDEX IF NOT EXISTS idx_records_expires          ON records (expires_at);
        `);
      }
      if (needsSyncMigrate) {
        this.db.exec(`
          CREATE TABLE sync_state_v2 (
            profile         TEXT NOT NULL DEFAULT 'default',
            source          TEXT NOT NULL,
            last_sync_at    TEXT NOT NULL,
            granted_scopes  TEXT NOT NULL DEFAULT '[]',
            warnings        TEXT NOT NULL DEFAULT '[]',
            PRIMARY KEY (profile, source)
          );
          INSERT INTO sync_state_v2 (profile, source, last_sync_at, granted_scopes, warnings)
          SELECT 'default', source, last_sync_at, granted_scopes, warnings FROM sync_state;
          DROP TABLE sync_state;
          ALTER TABLE sync_state_v2 RENAME TO sync_state;
        `);
      }
    });
    tx();
  }

  /**
   * Legacy v1 rows under the `"default"` profile bind `${source}|${category}|${id}` as AAD.
   * Secondary profiles bind `${profile}|${source}|${category}|${id}` to prevent cross-profile swap.
   */
  private aad(profile: string, source: string, category: string, id: string): string {
    return profile === DEFAULT_PROFILE_ID ? `${source}|${category}|${id}` : `${profile}|${source}|${category}|${id}`;
  }

  private encode(profile: string, source: string, category: string, id: string, value: unknown): string {
    const json = JSON.stringify(value);
    return this.encrypt ? sealToString(json, this.key!, this.aad(profile, source, category, id)) : json;
  }

  private decode(row: { profile: string; source: string; category: string; id: string; payload: string; encrypted: number }): unknown {
    if (row.encrypted) {
      if (!this.key) throw new Error("Encrypted cache rows present but no key configured");
      return JSON.parse(openFromString(row.payload, this.key, this.aad(row.profile, row.source, row.category, row.id)));
    }
    return JSON.parse(row.payload);
  }

  private computeExpiresAt(): number {
    return this.ttlMs === 0 ? Number.MAX_SAFE_INTEGER : this.now() + this.ttlMs;
  }

  /** Atomically replace all cached records for a source within a profile with a fresh sync result. */
  replaceSource(result: SyncResult, profile?: string): void {
    const prof = normalizeProfileId(profile ?? result.profile);
    const fetchedAt = new Date(this.now()).toISOString();
    const expiresAt = this.computeExpiresAt();
    const insert = this.db.prepare(
      "INSERT OR REPLACE INTO records (profile, id, source, category, payload, encrypted, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const put = (category: RecordCategory, id: string, value: unknown) =>
      insert.run(prof, id, result.source, category, this.encode(prof, result.source, category, id, value), this.encrypt ? 1 : 0, fetchedAt, expiresAt);

    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM records WHERE profile = ? AND source = ?").run(prof, result.source);
      const r = result.records;
      if (r.patient) put("patient", r.patient.id, r.patient);
      for (const x of r.allergies) put("allergy", x.id, x);
      for (const x of r.medications) put("medication", x.id, x);
      for (const x of r.conditions) put("condition", x.id, x);
      for (const x of r.immunizations) put("immunization", x.id, x);
      for (const x of r.vitals) put("vital", x.id, x);
      for (const x of r.notes) put("note", x.id, x);
      this.db
        .prepare(
          "INSERT OR REPLACE INTO sync_state (profile, source, last_sync_at, granted_scopes, warnings) VALUES (?, ?, ?, ?, ?)",
        )
        .run(prof, result.source, fetchedAt, JSON.stringify(result.grantedScopes), JSON.stringify(result.warnings));
    });
    tx();
  }

  /** Incrementally upsert fresh records for a source within a profile without deleting older cached history. */
  mergeSource(result: SyncResult, profile?: string): void {
    const prof = normalizeProfileId(profile ?? result.profile);
    const fetchedAt = new Date(this.now()).toISOString();
    const expiresAt = this.computeExpiresAt();
    const insert = this.db.prepare(
      "INSERT OR REPLACE INTO records (profile, id, source, category, payload, encrypted, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const put = (category: RecordCategory, id: string, value: unknown) =>
      insert.run(prof, id, result.source, category, this.encode(prof, result.source, category, id, value), this.encrypt ? 1 : 0, fetchedAt, expiresAt);

    // For each vital stream refreshed in this sync (keeping `:rollUp` / `:dailyRollUp` buckets
    // isolated from raw sample rows), replace stale/un-reconciled rows inside the newly synced
    // `[minMs, maxMs]` span while preserving both older historical rows (`< minMs`) and any
    // fresher readings already cached (`> maxMs`) when upstream reconciliation lags.
    const vitalStreamKey = (v: Vital): string =>
      `${v.type}|${/:(?:dailyRollUp|rollUp)$/.test(v.attribution?.sourceRef ?? "") ? "rollup" : "raw"}`;
    const boundsByStream = new Map<string, { minMs: number; maxMs: number }>();
    const incomingIdsByStream = new Map<string, Set<string>>();
    const incomingSleepIntervals: Array<{ id: string; startMs: number; endMs: number }> = [];

    for (const v of result.records.vitals) {
      if (!v.effectiveDate) continue;
      const startMs = Date.parse(v.effectiveDate);
      if (Number.isNaN(startMs)) continue;
      const endBoundMs =
        v.effectiveEnd && !Number.isNaN(Date.parse(v.effectiveEnd)) ? Math.max(startMs, Date.parse(v.effectiveEnd)) : startMs;
      const sk = vitalStreamKey(v);
      const prev = boundsByStream.get(sk);
      if (!prev) {
        boundsByStream.set(sk, { minMs: startMs, maxMs: endBoundMs });
      } else {
        if (startMs < prev.minMs) prev.minMs = startMs;
        if (endBoundMs > prev.maxMs) prev.maxMs = endBoundMs;
      }
      let idSet = incomingIdsByStream.get(sk);
      if (!idSet) {
        idSet = new Set();
        incomingIdsByStream.set(sk, idSet);
      }
      idSet.add(v.id);
      if (v.type === "sleep") {
        const endMs = v.effectiveEnd ? Date.parse(v.effectiveEnd) : startMs + Math.max(1, v.value ?? 60) * 60_000;
        if (!Number.isNaN(endMs) && endMs > startMs) incomingSleepIntervals.push({ id: v.id, startMs, endMs });
      }
    }

    const staleVitalIdsToPrune: string[] = [];
    if (boundsByStream.size > 0) {
      const existingVitals = this.list("vital", result.source, prof);
      for (const ev of existingVitals) {
        if (!ev.effectiveDate) continue;
        const sk = vitalStreamKey(ev);
        const incomingIds = incomingIdsByStream.get(sk);
        if (incomingIds?.has(ev.id)) continue;
        const evStart = Date.parse(ev.effectiveDate);
        if (Number.isNaN(evStart)) continue;
        const bounds = boundsByStream.get(sk);
        if (incomingIds && bounds && evStart >= bounds.minMs && evStart <= bounds.maxMs) {
          staleVitalIdsToPrune.push(ev.id);
          continue;
        }
        if (ev.type === "sleep" && incomingSleepIntervals.length > 0 && !incomingIdsByStream.get("sleep|raw")?.has(ev.id)) {
          const evEnd = ev.effectiveEnd ? Date.parse(ev.effectiveEnd) : evStart + Math.max(1, ev.value ?? 60) * 60_000;
          if (!Number.isNaN(evEnd) && evEnd > evStart) {
            const overlaps = incomingSleepIntervals.some((inc) => {
              const overlapMs = Math.min(evEnd, inc.endMs) - Math.max(evStart, inc.startMs);
              if (overlapMs <= 0) return false;
              const shorterMs = Math.min(evEnd - evStart, inc.endMs - inc.startMs);
              return overlapMs >= shorterMs * 0.5;
            });
            if (overlaps) staleVitalIdsToPrune.push(ev.id);
          }
        }
      }
    }

    const del = this.db.prepare("DELETE FROM records WHERE profile = ? AND source = ? AND category = 'vital' AND id = ?");
    const tx = this.db.transaction(() => {
      for (const oldId of staleVitalIdsToPrune) del.run(prof, result.source, oldId);
      const r = result.records;
      if (r.patient) put("patient", r.patient.id, r.patient);
      for (const x of r.allergies) put("allergy", x.id, x);
      for (const x of r.medications) put("medication", x.id, x);
      for (const x of r.conditions) put("condition", x.id, x);
      for (const x of r.immunizations) put("immunization", x.id, x);
      for (const x of r.vitals) put("vital", x.id, x);
      for (const x of r.notes) put("note", x.id, x);
      this.db
        .prepare(
          "INSERT OR REPLACE INTO sync_state (profile, source, last_sync_at, granted_scopes, warnings) VALUES (?, ?, ?, ?, ?)",
        )
        .run(prof, result.source, fetchedAt, JSON.stringify(result.grantedScopes), JSON.stringify(result.warnings));
    });
    tx();
  }

  /** Delete expired rows (no-op when ttlHours is 0). Returns number of rows removed. */
  prune(): number {
    if (this.ttlMs === 0) return 0;
    return this.db.prepare("DELETE FROM records WHERE expires_at <= ?").run(this.now()).changes;
  }

  list<C extends RecordCategory>(category: C, source?: SourceId, profile?: string): CategoryMap[C][] {
    this.prune();
    const prof = normalizeProfileId(profile);
    const rows = (
      source
        ? this.db.prepare("SELECT * FROM records WHERE profile = ? AND category = ? AND source = ?").all(prof, category, source)
        : this.db.prepare("SELECT * FROM records WHERE profile = ? AND category = ?").all(prof, category)
    ) as Array<{ profile: string; source: string; category: string; id: string; payload: string; encrypted: number }>;
    return rows.map((row) => {
      const decoded = this.decode(row);
      if (category === "vital") {
        return normalizeVitalToEnglishUnits(decoded as Vital) as CategoryMap[C];
      }
      if (category === "medication") {
        const med = decoded as Medication;
        return (med.frequency ? { ...med, frequency: humanizeMedicationFrequency(med.frequency) } : med) as CategoryMap[C];
      }
      return decoded as CategoryMap[C];
    });
  }

  getAll(profile?: string): NormalizedRecords {
    const prof = normalizeProfileId(profile);
    const out = emptyRecords();
    const patients = this.list("patient", undefined, prof);
    out.patient = patients.find((p) => p.attribution.source === "epic-fhir") ?? patients[0];
    out.allergies = this.list("allergy", undefined, prof);
    out.medications = this.list("medication", undefined, prof);
    out.conditions = this.list("condition", undefined, prof);
    out.immunizations = this.list("immunization", undefined, prof);
    out.vitals = this.list("vital", undefined, prof);
    out.notes = this.list("note", undefined, prof);
    return out;
  }

  syncStates(profile?: string): SyncState[] {
    const prof = normalizeProfileId(profile);
    const rows = this.db.prepare("SELECT * FROM sync_state WHERE profile = ? ORDER BY source").all(prof) as Array<{
      profile: string;
      source: SourceId;
      last_sync_at: string;
      granted_scopes: string;
      warnings: string;
    }>;
    return rows.map((r) => ({
      source: r.source,
      profile: r.profile,
      lastSyncAt: r.last_sync_at,
      grantedScopes: JSON.parse(r.granted_scopes) as string[],
      warnings: JSON.parse(r.warnings) as string[],
    }));
  }

  /** List all profile ids present in sync_state or records (always includes "default" when present). */
  listProfiles(): string[] {
    const rows = this.db
      .prepare("SELECT DISTINCT profile FROM sync_state UNION SELECT DISTINCT profile FROM records ORDER BY profile")
      .all() as Array<{ profile: string }>;
    return rows.map((r) => r.profile);
  }

  /** Raw row access for tests/auditing (verifies encryption at rest). */
  rawPayloads(): string[] {
    return (this.db.prepare("SELECT payload FROM records").all() as Array<{ payload: string }>).map((r) => r.payload);
  }

  clear(source?: SourceId, profile?: string): void {
    if (profile !== undefined) {
      const prof = normalizeProfileId(profile);
      if (source) {
        this.db.prepare("DELETE FROM records WHERE profile = ? AND source = ?").run(prof, source);
        this.db.prepare("DELETE FROM sync_state WHERE profile = ? AND source = ?").run(prof, source);
      } else {
        this.db.prepare("DELETE FROM records WHERE profile = ?").run(prof);
        this.db.prepare("DELETE FROM sync_state WHERE profile = ?").run(prof);
      }
    } else if (source) {
      this.db.prepare("DELETE FROM records WHERE profile = ? AND source = ?").run(DEFAULT_PROFILE_ID, source);
      this.db.prepare("DELETE FROM sync_state WHERE profile = ? AND source = ?").run(DEFAULT_PROFILE_ID, source);
    } else {
      this.db.exec("DELETE FROM records; DELETE FROM sync_state;");
    }
    this.db.exec("VACUUM");
  }

  close(): void {
    this.db.close();
  }
}
