import { canonicalField, isDescriptiveField, sameValue } from "./normalize.js";
import type { CheckedFact } from "./verify.js";

export interface CheckedDocument {
  docId: string;
  name: string;
  facts: CheckedFact[];
}

export interface Evidence {
  docId: string;
  value: string;
  quote: string;
  position: CheckedFact["position"];
}

export interface Mismatch {
  field: string;
  description: string;
  sources: string[];
  evidence: Evidence[];
}

export interface ComparisonRow {
  field: string;
  values: { docId: string; value: string }[];
}

/** Compares verified facts in code, with no LLM involved. Unverified facts are ignored. */
export function compareFields(documents: CheckedDocument[]): {
  table: ComparisonRow[];
  mismatches: Mismatch[];
} {
  const fields = new Map<string, Map<string, CheckedFact[]>>(); // field -> docId -> distinct values
  for (const { docId, facts } of documents) {
    for (const fact of facts.filter((f) => f.verified)) {
      const field = canonicalField(fact.field);
      const byDoc = fields.get(field) ?? new Map<string, CheckedFact[]>();
      fields.set(field, byDoc);
      const known = byDoc.get(docId) ?? [];
      byDoc.set(docId, known);
      if (!known.some((other) => sameValue(other.value, fact.value))) known.push(fact);
    }
  }

  const names = new Map(documents.map(({ docId, name }) => [docId, name]));
  const joined = (facts: CheckedFact[]) => facts.map((fact) => fact.value).join(", ");
  // Fields that several documents share come first; they are what there is to compare.
  const entries = [...fields].sort(([, a], [, b]) => Number(b.size > 1) - Number(a.size > 1));
  return {
    table: entries.map(([field, byDoc]) => ({
      field,
      values: [...byDoc].map(([docId, facts]) => ({ docId, value: joined(facts) })),
    })),
    mismatches: entries
      .filter(([field, byDoc]) => !isDescriptiveField(field) && hasConflict([...byDoc.values()]))
      .map(([field, byDoc]) => ({
        field,
        description: [...byDoc]
          .map(([docId, facts]) => `${names.get(docId)}: ${joined(facts)}`)
          .join("; "),
        sources: [...byDoc.keys()],
        evidence: [...byDoc].flatMap(([docId, facts]) => facts.map((f) => toEvidence(docId, f))),
      })),
  };
}

export function toEvidence(docId: string, { value, quote, position }: CheckedFact): Evidence {
  return { docId, value, quote, position };
}

/** True when some two documents have no value in common. */
function hasConflict(perDocument: CheckedFact[][]): boolean {
  return perDocument.some((a, i) =>
    perDocument.slice(i + 1).some((b) => !a.some((x) => b.some((y) => sameValue(x.value, y.value)))),
  );
}
