import { beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { analyzeDocuments } from "../src/ai/analyzeDocuments.js";
import { InvalidOutputError, type LlmClient } from "../src/ai/llmClient.js";
import { MockClient } from "../src/ai/mockClient.js";
import { comparisonSchema } from "../src/ai/schemas.js";
import { HttpError } from "../src/errors.js";
import { chunkText } from "../src/pipeline/chunk.js";

const doc = (id: string, text: string) => ({ id, name: `${id}.txt`, chunks: chunkText(id, text) });
const docs = [
  doc("a", "SECRET PROSE\nrevenue: 100\nowner: Asha"),
  doc("b", "Revenue: 120"),
];

let llm: LlmClient;
beforeEach(() => {
  llm = new MockClient();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

test("extracts per document, then compares", async () => {
  const result = await analyzeDocuments(llm, "compare revenue", docs);
  expect(result.extractions[0]).toEqual({
    docId: "a",
    facts: [
      { field: "revenue", value: "100", quote: "revenue: 100" },
      { field: "owner", value: "Asha", quote: "owner: Asha" },
    ],
  });
  expect(result.comparisonTable[0]).toEqual({
    field: "revenue",
    values: [
      { docId: "a", value: "100" },
      { docId: "b", value: "120" },
    ],
  });
  expect(result.discrepancies).toMatchObject([
    { field: "revenue", sources: ["a", "b"], kind: "fact" },
  ]);
  expect(result.missingInformation).toEqual([{ field: "owner", docId: "b" }]);
  expect(await analyzeDocuments(llm, "compare revenue", docs)).toEqual(result);
});

test("pass 1 sees one document per call and pass 2 sees no document text", async () => {
  const extract = vi.spyOn(llm, "extractFacts");
  const compare = vi.spyOn(llm, "compareFacts");
  await analyzeDocuments(llm, "x", docs);
  expect(extract.mock.calls.map(([input]) => input.document.id)).toEqual(["a", "b"]);
  expect(compare).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(compare.mock.calls[0]![0])).not.toContain("SECRET PROSE");
});

test.each<[string, () => Promise<string>, RegExp]>([
  ["broken JSON", async () => "{oops", /Not valid JSON/],
  ["wrong shape", async () => '{"docId":"a"}', /facts/],
  ["another document's id", async () => '{"docId":"zzz","facts":[]}', /docId/],
  ["incomplete reply", () => Promise.reject(new InvalidOutputError("cut off")), /cut off/],
])("retries once with the error after %s", async (_label, bad, message) => {
  const extract = vi.spyOn(llm, "extractFacts").mockImplementationOnce(bad);
  const result = await analyzeDocuments(llm, "x", docs.slice(0, 1));
  expect(result.extractions[0]?.docId).toBe("a");
  expect(extract).toHaveBeenCalledTimes(2);
  expect(extract.mock.calls[0]![1]).toBeUndefined();
  expect(extract.mock.calls[1]![1]).toMatch(message);
});

test("never logs or returns the text of an invalid reply", async () => {
  vi.spyOn(llm, "extractFacts").mockResolvedValue("PRIVATE TEXT");
  const error = await analyzeDocuments(llm, "x", docs.slice(0, 1)).catch((err: unknown) => err);
  expect(error).toMatchObject({ code: "llm_invalid_output", details: "Not valid JSON" });
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("PRIVATE");
});

test("the comparison schema rejects a source docId that was not uploaded", () => {
  const schema = comparisonSchema(z.enum(["a", "b"]));
  const withSources = (sources: string[]) => ({
    summary: "s",
    comparisonTable: [],
    discrepancies: [{ field: "name", description: "differs", sources, kind: "fact" }],
    missingInformation: [],
  });
  expect(schema.safeParse(withSources(["a", "b"])).success).toBe(true);
  const rejected = schema.safeParse(withSources(["a", "not-uploaded"]));
  expect(rejected.error?.issues.map((issue) => issue.path)).toEqual([
    ["discrepancies", 0, "sources", 1],
  ]);
});

test("gives a clear error after the second invalid comparison", async () => {
  const invalid = {
    summary: "s",
    comparisonTable: [],
    discrepancies: [],
    missingInformation: [{ field: "f", docId: "unknown" }],
  };
  const compare = vi.spyOn(llm, "compareFacts").mockResolvedValue(JSON.stringify(invalid));
  await expect(analyzeDocuments(llm, "x", docs)).rejects.toMatchObject({
    status: 502,
    code: "llm_invalid_output",
    message: expect.stringContaining("comparing the documents"),
    details: expect.stringContaining("missingInformation"),
  });
  expect(compare).toHaveBeenCalledTimes(2);
});

test("does not retry errors that a corrected reply can't fix", async () => {
  const error = new HttpError(503, "llm_rate_limited", "later");
  const extract = vi.spyOn(llm, "extractFacts").mockRejectedValue(error);
  await expect(analyzeDocuments(llm, "x", docs.slice(0, 1))).rejects.toBe(error);
  expect(extract).toHaveBeenCalledTimes(1);
});
