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
    provider: "mock",
    summary: "They differ.",
    comparisonTable: [{ field: "price", values: [{ docId: "b", value: "5 | 6\nUSD" }] }],
    discrepancies: [
      { field: "price", description: "Differs", sources: ["a", "b"], kind: "interpretation" },
    ],
    missingInformation: [{ field: "price", docId: "a" }],
  },
};

test("renders the result as Markdown with one column per document", () => {
  const md = toMarkdown(analysis, documentNames(["a", "b"], [doc("a", "one.txt"), doc("b", "two.txt")]));
  expect(md).toContain("| Field | one.txt | two.txt |\n| --- | --- | --- |\n| price | — | 5 \\| 6 USD |");
  expect(md).toContain("- **price** (AI interpretation): Differs _Sources: one.txt, two.txt_");
  expect(md).toContain("- **price**: not in one.txt");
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
