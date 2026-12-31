import { expect, test } from "vitest";
import type { Analysis, DocumentSummary } from "../src/api";
import { checkFiles } from "../src/files";
import { documentNames, toMarkdown } from "../src/format";

const doc = (id: string, original_name: string): DocumentSummary => ({
  id,
  original_name,
  type: "txt",
  status: "ready",
  error: null,
  created_at: "",
});

const analysis: Analysis = {
  id: "x",
  instruction: "compare",
  result: {
    documentIds: ["a", "b"],
    provider: "anthropic",
    summary: "They differ.",
    comparisonTable: [{ field: "price", values: [{ docId: "b", value: "5 | 6\nUSD" }] }],
    discrepancies: [
      { field: "price", description: "Differs", sources: ["a", "b"], kind: "interpretation", severity: "low", evidence: [] },
      { field: "total", description: "1 / 2", sources: ["a", "b"], kind: "fact", severity: "high", evidence: [] },
    ],
    missingInformation: [{ field: "price", docId: "a" }],
    extractions: [
      {
        docId: "b",
        facts: [
          { field: "price", value: "5", quote: "5", verified: true, position: { start: 0, end: 1 } },
          { field: "tax", value: "9", quote: "tax 9", verified: false, position: null },
        ],
      },
    ],
    metrics: { inputTokens: 1234, outputTokens: 56, costUsd: 0.00606, durationMs: 2340 },
  },
};

test("renders the result as Markdown with one column per document", () => {
  const md = toMarkdown(analysis, documentNames(["a", "b"], [doc("a", "one.txt"), doc("b", "two.txt")]));
  expect(md).toContain("| Field | one.txt | two.txt |\n| --- | --- | --- |\n| price | — | 5 \\| 6 USD |");
  expect(md).toContain(
    "- **total** (Extracted fact, high): 1 / 2 _Sources: one.txt, two.txt_\n" +
      "- **price** (AI interpretation, low): Differs _Sources: one.txt, two.txt_",
  );
  expect(md).toContain("- **price**: not in one.txt");
  expect(md).toContain("## Unverified (not used in the comparison)\n\n- **tax**: 9 (two.txt)");
  expect(md).toContain("_1,234 input + 56 output tokens, 2.3 s, about $0.006_");
});

test("numbers documents that share a name", () => {
  const names = documentNames(["a", "b"], [doc("a", "same.txt"), doc("b", "same.txt")]);
  expect([...names.values()]).toEqual(["same.txt", "same.txt (2)"]);
});

test("checks files one by one and fills in a blank type", () => {
  const { accepted, rejected } = checkFiles([
    new File(["x"], "a.CSV"),
    new File(["x"], "b.exe"),
    new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.txt", { type: "text/plain" }),
    ...Array.from({ length: 5 }, (_, i) => new File(["x"], `${i}.txt`, { type: "text/plain" })),
  ]);
  expect(accepted).toHaveLength(5);
  expect(accepted[0]!.type).toBe("text/csv");
  expect(rejected.map((r) => r.name)).toEqual(["b.exe", "big.txt", "4.txt"]);
});
