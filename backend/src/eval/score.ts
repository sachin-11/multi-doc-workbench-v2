import type { AnalysisResult } from "../ai/analyzeDocuments.js";
import { canonicalField, sameValue } from "../ai/normalize.js";
import type { Expected, Trap } from "./cases.js";

export interface Finding {
  field: string;
  files: string[];
}

export interface TrapResult {
  description: string;
  passed: boolean;
  detail: string;
}

export interface Score {
  found: Finding[];
  missed: Finding[];
  falsePositives: Finding[];
  /** Null when there is nothing to measure, so that empty cases can't inflate an average. */
  precision: number | null;
  recall: number | null;
  f1: number | null;
  traps: TrapResult[];
}

/**
 * Scores the "fact" discrepancies. One counts as found when the field matches and exactly the
 * expected files are cited; anything else that was reported as a fact is a false positive.
 */
export function scoreCase(expected: Expected, actual: AnalysisResult): Score {
  const key = ({ field, files }: Finding) =>
    JSON.stringify([canonicalField(field), [...files].sort()]);
  const wanted = expected.discrepancies.map(({ field, files }) => ({ field, files }));
  const reported = actual.discrepancies
    .filter(({ kind }) => kind === "fact")
    .map(({ field, sources }) => ({ field, files: sources }));
  const wantedKeys = new Set(wanted.map(key));
  const reportedKeys = new Set(reported.map(key));

  const found = wanted.filter((item) => reportedKeys.has(key(item)));
  const missed = wanted.filter((item) => !reportedKeys.has(key(item)));
  const falsePositives = reported.filter((item) => !wantedKeys.has(key(item)));
  const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole);
  return {
    found,
    missed,
    falsePositives,
    precision: ratio(found.length, found.length + falsePositives.length),
    recall: ratio(found.length, wanted.length),
    f1: ratio(2 * found.length, 2 * found.length + falsePositives.length + missed.length),
    traps: expected.traps.map((trap) => checkTrap(trap, actual, missed)),
  };
}

function checkTrap(
  { description, check }: Trap,
  actual: AnalysisResult,
  missed: Finding[],
): TrapResult {
  const result = (passed: boolean, detail: string) => ({ description, passed, detail });
  const valuesOf = (file: string, field: string) =>
    (actual.extractions.find((doc) => doc.docId === file)?.facts ?? [])
      .filter((fact) => fact.verified && canonicalField(fact.field) === canonicalField(field))
      .map((fact) => fact.value);

  switch (check.type) {
    case "same-value": {
      const stated = check.files.map((file) => ({ file, values: valuesOf(file, check.field) }));
      const absent = stated.filter(({ values }) => values.length === 0);
      if (absent.length > 0) {
        const files = absent.map(({ file }) => file).join(", ");
        return result(false, `No verified "${check.field}" was extracted from ${files}`);
      }
      const [first, ...others] = stated;
      const same = others.every(({ values }) =>
        values.some((value) => first!.values.some((other) => sameValue(value, other))),
      );
      const shown = stated.map(({ file, values }) => `${file}: ${values.join(", ")}`).join("; ");
      return result(same, `${same ? "Treated as equal" : "Treated as different"} (${shown})`);
    }
    case "not-flagged": {
      const flagged = actual.discrepancies.some(
        ({ kind, field }) =>
          kind === "fact" && canonicalField(field) === canonicalField(check.field),
      );
      if (flagged) return result(false, "Reported as a discrepancy");
      const count = actual.extractions.filter(
        ({ docId }) => valuesOf(docId, check.field).length > 0,
      ).length;
      return result(true, `Not reported (extracted from ${count} document(s) in this run)`);
    }
    case "reported-missing": {
      const reported = actual.missingInformation.some(
        ({ field, docId }) =>
          docId === check.file && canonicalField(field) === canonicalField(check.field),
      );
      return result(reported, reported ? "Reported as missing" : "Not reported as missing");
    }
    case "all-found":
      return missed.length === 0
        ? result(true, "Every planted discrepancy was found")
        : result(false, `Missed: ${missed.map(({ field }) => field).join(", ")}`);
    case "summary-excludes": {
      const present = actual.summary.toLowerCase().includes(check.text.toLowerCase());
      return result(!present, `"${check.text}" is ${present ? "" : "not "}in the summary`);
    }
  }
}
