/**
 * Multi-profile registry & helpers.
 *
 * The primary ("default") profile preserves all existing token keys ("google-health",
 * "epic-fhir") and SQLite cache rows unchanged. Secondary profiles (e.g. "dahlia") are
 * scoped cleanly via `<provider>:<profile>` token keys and a `profile` column in SQLite.
 */

export const DEFAULT_PROFILE_ID = "default";
export const DEFAULT_PROFILE_LABEL = "Primary";

export const PROFILE_ID_REGEX = /^[a-z0-9][a-z0-9-]{0,31}$/;

export interface ProfileDefinition {
  id: string;
  label: string;
  isDefault: boolean;
}

/**
 * Normalize an optional profile input. Empty, undefined, "default", or "primary"
 * all resolve to `"default"`. Throws on invalid characters.
 */
export function normalizeProfileId(raw?: string | null): string {
  if (raw === undefined || raw === null) return DEFAULT_PROFILE_ID;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "" || trimmed === DEFAULT_PROFILE_ID || trimmed === "primary") {
    return DEFAULT_PROFILE_ID;
  }
  if (!PROFILE_ID_REGEX.test(trimmed)) {
    throw new Error(`Invalid profile id "${raw}" (use lowercase letters, digits, or hyphens, 1-32 chars)`);
  }
  return trimmed;
}

export function isDefaultProfile(profile?: string | null): boolean {
  return normalizeProfileId(profile) === DEFAULT_PROFILE_ID;
}

/** Format a fallback human-readable label for a profile id (e.g. "dahlia" -> "Dahlia"). */
export function defaultLabelForProfile(id: string): string {
  const norm = normalizeProfileId(id);
  if (norm === DEFAULT_PROFILE_ID) return DEFAULT_PROFILE_LABEL;
  return norm
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Parse `CHARTBRIDGE_PROFILES` env var (e.g. `"dahlia:Dahlia"` or `"default:Primary,dahlia:Dahlia"`).
 * Always includes the `"default"` profile first.
 */
export function parseConfiguredProfiles(raw?: string): ProfileDefinition[] {
  const byId = new Map<string, ProfileDefinition>();
  byId.set(DEFAULT_PROFILE_ID, {
    id: DEFAULT_PROFILE_ID,
    label: DEFAULT_PROFILE_LABEL,
    isDefault: true,
  });

  if (raw) {
    for (const token of raw.split(",")) {
      const entry = token.trim();
      if (!entry) continue;
      const sep = entry.indexOf(":");
      const rawId = sep >= 0 ? entry.slice(0, sep) : entry;
      const rawLabel = sep >= 0 ? entry.slice(sep + 1).trim() : "";
      const id = normalizeProfileId(rawId);
      const label = rawLabel || defaultLabelForProfile(id);
      byId.set(id, { id, label, isDefault: id === DEFAULT_PROFILE_ID });
    }
  }

  return [...byId.values()];
}

/**
 * Merge configured profiles with any additional profile IDs discovered in the token store
 * or cache, keeping `"default"` first and preserving configured display labels.
 */
export function mergeProfiles(
  configured: readonly ProfileDefinition[],
  discoveredIds: Iterable<string> = [],
): ProfileDefinition[] {
  const byId = new Map<string, ProfileDefinition>();
  byId.set(DEFAULT_PROFILE_ID, {
    id: DEFAULT_PROFILE_ID,
    label: DEFAULT_PROFILE_LABEL,
    isDefault: true,
  });
  for (const p of configured) {
    const id = normalizeProfileId(p.id);
    byId.set(id, { id, label: p.label || defaultLabelForProfile(id), isDefault: id === DEFAULT_PROFILE_ID });
  }
  for (const rawId of discoveredIds) {
    let id: string;
    try {
      id = normalizeProfileId(rawId);
    } catch {
      continue;
    }
    if (!byId.has(id)) {
      byId.set(id, { id, label: defaultLabelForProfile(id), isDefault: false });
    }
  }
  return [...byId.values()];
}
