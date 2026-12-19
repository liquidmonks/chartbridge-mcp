/**
 * In-memory ranked search over decrypted cached records. Avoids persisting a plaintext
 * full-text index on disk. Personal record volumes (thousands of rows) make this cheap.
 */
import type { NormalizedRecords, SourceAttribution } from "../adapters/types.js";

export type SearchCategory = "conditions" | "medications" | "allergies" | "immunizations" | "vitals" | "notes";

export const SEARCH_CATEGORIES: readonly SearchCategory[] = [
  "conditions",
  "medications",
  "allergies",
  "immunizations",
  "vitals",
  "notes",
];

export interface SearchHit {
  category: SearchCategory;
  id: string;
  title: string;
  date?: string;
  snippet: string;
  score: number;
  attribution: SourceAttribution;
}

interface Doc {
  category: SearchCategory;
  id: string;
  title: string;
  body: string;
  date?: string;
  attribution: SourceAttribution;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}.\-\s]/gu, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((t) => t.length >= 2);
}

function codesText(codes: Array<{ code?: string; display?: string }>): string {
  return codes.map((c) => `${c.code ?? ""} ${c.display ?? ""}`).join(" ");
}

function buildDocs(r: NormalizedRecords): Doc[] {
  const docs: Doc[] = [];
  for (const c of r.conditions)
    docs.push({ category: "conditions", id: c.id, title: c.display, body: `${codesText(c.codes)} ${c.clinicalStatus ?? ""}`, date: c.onsetDate ?? c.recordedDate, attribution: c.attribution });
  for (const m of r.medications)
    docs.push({ category: "medications", id: m.id, title: m.name, body: `${codesText(m.codes)} ${m.dose ?? ""} ${m.frequency ?? ""} ${m.status} ${m.prescriber ?? ""}`, date: m.authoredOn, attribution: m.attribution });
  for (const a of r.allergies)
    docs.push({ category: "allergies", id: a.id, title: a.substance, body: `${codesText(a.codes)} ${a.reactions.join(" ")} ${a.criticality ?? ""}`, date: a.recordedDate, attribution: a.attribution });
  for (const i of r.immunizations)
    docs.push({ category: "immunizations", id: i.id, title: i.vaccine, body: `${i.cvxCode ?? ""} ${i.status}`, date: i.occurrenceDate, attribution: i.attribution });
  for (const v of r.vitals)
    docs.push({ category: "vitals", id: v.id, title: v.label, body: `${v.type} ${v.value ?? ""} ${v.unit ?? ""} ${(v.components ?? []).map((c) => `${c.label} ${c.value}`).join(" ")}`, date: v.effectiveDate, attribution: v.attribution });
  for (const n of r.notes)
    docs.push({ category: "notes", id: n.id, title: n.title, body: `${n.type ?? ""} ${n.authors.join(" ")} ${n.text ?? ""}`, date: n.date, attribution: n.attribution });
  return docs;
}

function snippetFor(body: string, terms: string[], width = 160): string {
  const lower = body.toLowerCase();
  let idx = -1;
  for (const t of terms) {
    idx = lower.indexOf(t);
    if (idx >= 0) break;
  }
  const start = Math.max(0, (idx < 0 ? 0 : idx) - width / 2);
  const s = body.slice(start, start + width).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${s}${start + width < body.length ? "…" : ""}`;
}

export function searchRecords(
  records: NormalizedRecords,
  query: string,
  opts: { category?: SearchCategory; limit?: number } = {},
): SearchHit[] {
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0) return [];
  const hits: SearchHit[] = [];
  for (const d of buildDocs(records)) {
    if (opts.category && d.category !== opts.category) continue;
    const titleTokens = tokenize(d.title);
    const bodyTokens = tokenize(d.body);
    let score = 0;
    let matched = 0;
    for (const t of terms) {
      const inTitle = titleTokens.filter((x) => x.startsWith(t)).length;
      const inBody = bodyTokens.filter((x) => x.startsWith(t)).length;
      if (inTitle + inBody > 0) matched++;
      score += inTitle * 3 + Math.min(inBody, 5);
    }
    if (matched === 0) continue;
    // Reward documents matching all query terms.
    score *= matched / terms.length;
    hits.push({
      category: d.category,
      id: d.id,
      title: d.title,
      date: d.date,
      snippet: snippetFor(`${d.title}. ${d.body}`, terms),
      score: Math.round(score * 100) / 100,
      attribution: d.attribution,
    });
  }
  hits.sort((a, b) => b.score - a.score || (b.date ?? "").localeCompare(a.date ?? ""));
  return hits.slice(0, opts.limit ?? 20);
}
