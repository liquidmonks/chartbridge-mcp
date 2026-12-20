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
import { emptyRecords } from "../adapters/types.js";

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
    this.db.exec(loadSchema());
    this.db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1')").run();
  }

  private aad(source: string, category: string, id: string): string {
    return `${source}|${category}|${id}`;
  }

  private encode(source: string, category: string, id: string, value: unknown): string {
    const json = JSON.stringify(value);
    return this.encrypt ? sealToString(json, this.key!, this.aad(source, category, id)) : json;
  }

  private decode(row: { source: string; category: string; id: string; payload: string; encrypted: number }): unknown {
    if (row.encrypted) {
      if (!this.key) throw new Error("Encrypted cache rows present but no key configured");
      return JSON.parse(openFromString(row.payload, this.key, this.aad(row.source, row.category, row.id)));
    }
    return JSON.parse(row.payload);
  }

  /** Atomically replace all cached records for a source with a fresh sync result. */
  replaceSource(result: SyncResult): void {
    const fetchedAt = new Date(this.now()).toISOString();
    const expiresAt = this.now() + this.ttlMs;
    const insert = this.db.prepare(
      "INSERT OR REPLACE INTO records (id, source, category, payload, encrypted, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    const put = (category: RecordCategory, id: string, value: unknown) =>
      insert.run(id, result.source, category, this.encode(result.source, category, id, value), this.encrypt ? 1 : 0, fetchedAt, expiresAt);

    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM records WHERE source = ?").run(result.source);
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
          "INSERT OR REPLACE INTO sync_state (source, last_sync_at, granted_scopes, warnings) VALUES (?, ?, ?, ?)",
        )
        .run(result.source, fetchedAt, JSON.stringify(result.grantedScopes), JSON.stringify(result.warnings));
    });
    tx();
  }

  /** Incrementally upsert fresh records for a source without deleting older cached history. */
  mergeSource(result: SyncResult): void {
    const fetchedAt = new Date(this.now()).toISOString();
    const expiresAt = this.now() + this.ttlMs;
    const insert = this.db.prepare(
      "INSERT OR REPLACE INTO records (id, source, category, payload, encrypted, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    const put = (category: RecordCategory, id: string, value: unknown) =>
      insert.run(id, result.source, category, this.encode(result.source, category, id, value), this.encrypt ? 1 : 0, fetchedAt, expiresAt);

    const tx = this.db.transaction(() => {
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
          "INSERT OR REPLACE INTO sync_state (source, last_sync_at, granted_scopes, warnings) VALUES (?, ?, ?, ?)",
        )
        .run(result.source, fetchedAt, JSON.stringify(result.grantedScopes), JSON.stringify(result.warnings));
    });
    tx();
  }

  /** Delete expired rows. Returns number of rows removed. */
  prune(): number {
    return this.db.prepare("DELETE FROM records WHERE expires_at <= ?").run(this.now()).changes;
  }

  list<C extends RecordCategory>(category: C, source?: SourceId): CategoryMap[C][] {
    this.prune();
    const rows = (
      source
        ? this.db.prepare("SELECT * FROM records WHERE category = ? AND source = ?").all(category, source)
        : this.db.prepare("SELECT * FROM records WHERE category = ?").all(category)
    ) as Array<{ source: string; category: string; id: string; payload: string; encrypted: number }>;
    return rows.map((row) => this.decode(row) as CategoryMap[C]);
  }

  getAll(): NormalizedRecords {
    const out = emptyRecords();
    const patients = this.list("patient");
    out.patient = patients.find((p) => p.attribution.source === "epic-fhir") ?? patients[0];
    out.allergies = this.list("allergy");
    out.medications = this.list("medication");
    out.conditions = this.list("condition");
    out.immunizations = this.list("immunization");
    out.vitals = this.list("vital");
    out.notes = this.list("note");
    return out;
  }

  syncStates(): SyncState[] {
    const rows = this.db.prepare("SELECT * FROM sync_state ORDER BY source").all() as Array<{
      source: SourceId;
      last_sync_at: string;
      granted_scopes: string;
      warnings: string;
    }>;
    return rows.map((r) => ({
      source: r.source,
      lastSyncAt: r.last_sync_at,
      grantedScopes: JSON.parse(r.granted_scopes) as string[],
      warnings: JSON.parse(r.warnings) as string[],
    }));
  }

  /** Raw row access for tests/auditing (verifies encryption at rest). */
  rawPayloads(): string[] {
    return (this.db.prepare("SELECT payload FROM records").all() as Array<{ payload: string }>).map((r) => r.payload);
  }

  clear(source?: SourceId): void {
    if (source) {
      this.db.prepare("DELETE FROM records WHERE source = ?").run(source);
      this.db.prepare("DELETE FROM sync_state WHERE source = ?").run(source);
    } else {
      this.db.exec("DELETE FROM records; DELETE FROM sync_state;");
    }
    this.db.exec("VACUUM");
  }

  close(): void {
    this.db.close();
  }
}
