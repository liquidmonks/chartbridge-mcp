/**
 * Phase 2 PharmacyAdapter contract — TYPED STUB ONLY.
 *
 * v1 ships no pharmacy integrations. This module performs zero network calls, holds no
 * credentials, and contains no scraping logic. Future adapters (e.g. CVS, Walgreens,
 * Express Scripts) must use official, user-authorized APIs and implement this interface.
 */
import type { SourceAttribution } from "../types.js";

export type PharmacyId = string;

export type PrescriptionStatus = "active" | "ready-for-pickup" | "filled" | "expired" | "cancelled" | "unknown";

export interface PharmacyPrescription {
  id: string;
  medicationName: string;
  strength?: string;
  quantity?: number;
  daysSupply?: number;
  refillsRemaining?: number;
  lastFilledDate?: string;
  nextRefillEligibleDate?: string;
  status: PrescriptionStatus;
  pharmacyName?: string;
  attribution: SourceAttribution;
}

export interface PharmacyAdapterCapabilities {
  listPrescriptions: boolean;
  refillStatus: boolean;
  /** Always false: refill requests or any write action are out of scope until a reviewed phase. */
  writeActions: false;
}

export interface PharmacyAdapter {
  readonly id: PharmacyId;
  readonly displayName: string;
  readonly capabilities: PharmacyAdapterCapabilities;
  isConfigured(): boolean;
  listPrescriptions(): Promise<PharmacyPrescription[]>;
}

export class PharmacyNotImplementedError extends Error {
  constructor(id: string) {
    super(`Pharmacy adapter "${id}" is a Phase 2 placeholder and is not implemented in v1.`);
    this.name = "PharmacyNotImplementedError";
  }
}

/** Inert placeholder. Never touches the network. */
export class PlaceholderPharmacyAdapter implements PharmacyAdapter {
  readonly capabilities: PharmacyAdapterCapabilities = {
    listPrescriptions: false,
    refillStatus: false,
    writeActions: false,
  };

  constructor(
    readonly id: PharmacyId = "placeholder",
    readonly displayName = "Pharmacy (Phase 2 placeholder)",
  ) {}

  isConfigured(): boolean {
    return false;
  }

  async listPrescriptions(): Promise<PharmacyPrescription[]> {
    throw new PharmacyNotImplementedError(this.id);
  }
}
