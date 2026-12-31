import type { AnalysisResult } from "../src/ai/analyzeDocuments.js";
import { canonicalField } from "../src/ai/normalize.js";
import type { Expected } from "./samples.js";

export interface Score {
  found: string[];
  missed: string[];
  falsePositives: string[];
  recall: number;
}

/**
 * Scores the "fact" discrepancies. One counts as found when the field matches and exactly the
 * expected files are cited; anything else that was reported as a fact is a false positive.
 */
export function score(
  expected: Expected["discrepancies"],
  actual: Pick<AnalysisResult["discrepancies"][number], "field" | "sources" | "kind">[],
): Score {
  const key = (field: string, files: string[]) =>
    `${canonicalField(field)} (${[...files].sort().join(", ")})`;
  const wanted = expected.map(({ field, files }) => key(field, files));
  const reported = actual
    .filter(({ kind }) => kind === "fact")
    .map(({ field, sources }) => key(field, sources));
  const found = wanted.filter((k) => reported.includes(k));
  return {
    found,
    missed: wanted.filter((k) => !reported.includes(k)),
    falsePositives: reported.filter((k) => !wanted.includes(k)),
    recall: wanted.length === 0 ? 1 : found.length / wanted.length,
  };
}
