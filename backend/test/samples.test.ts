import path from "node:path";
import { expect, test } from "vitest";
import { analyzeDocuments } from "../src/ai/analyzeDocuments.js";
import { MockClient } from "../src/ai/mockClient.js";
import { BACKEND_ROOT } from "../src/config.js";
import type { DocumentType } from "../src/fileTypes.js";
import { chunkText } from "../src/pipeline/chunk.js";
import { parseDocument } from "../src/pipeline/index.js";

async function loadSample(id: string, name: string, type: DocumentType) {
  const { text, error } = await parseDocument(path.join(BACKEND_ROOT, "../samples", name), type);
  if (text === null) throw new Error(`${name}: ${error}`);
  return { id, name, chunks: chunkText(id, text) };
}

test("mock analysis of the samples cites the right documents", async () => {
  const documents = await Promise.all([
    loadSample("form", "application_form.txt", "txt"),
    loadSample("bank", "bank_statement.csv", "csv"),
    loadSample("licence", "licence.pdf", "pdf"),
  ]);
  const result = await analyzeDocuments(new MockClient(), "Find mismatches", documents);

  // The planted differences, and nothing else.
  expect(
    Object.fromEntries(result.discrepancies.map(({ field, sources }) => [field, sources])),
  ).toEqual({
    name: ["form", "bank", "licence"],
    address: ["form", "bank", "licence"],
    "licence number": ["form", "licence"],
  });

  const values = (field: string) =>
    Object.fromEntries(
      result.comparisonTable
        .find((row) => row.field === field)!
        .values.map(({ docId, value }) => [docId, value]),
    );
  expect(values("name")).toEqual({
    form: "Rahul Mehta",
    bank: "Rahul Mehtaa",
    licence: "Rahul Mehta",
  });
  expect(values("licence number")).toEqual({
    form: "MP-TRD-2021-4587",
    licence: "MP-TRD-2021-4578",
  });
  expect(values("annual revenue")).toEqual({ form: "Rs 50 lakh" });
  expect(result.missingInformation).toContainEqual({ field: "licence number", docId: "bank" });
});
