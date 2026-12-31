import { beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { analyzeDocuments } from "../src/ai/analyzeDocuments.js";
import type { LlmClient, LlmReply } from "../src/ai/llmClient.js";
import { MockClient } from "../src/ai/mockClient.js";
import { reviewSchema } from "../src/ai/schemas.js";
import { HttpError } from "../src/errors.js";
import { chunkText } from "../src/pipeline/chunk.js";

const doc = (id: string, text: string) => ({ id, name: `${id}.txt`, chunks: chunkText(id, text) });
const docs = [
  doc("a", "SECRET PROSE\nrevenue: 100\nowner: Asha"),
  doc("b", "Annual Revenue: 120"),
];
const reply = (output: unknown, problem?: string): LlmReply => ({
  text: typeof output === "string" ? output : JSON.stringify(output),
  usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.01 },
  ...(problem && { problem }),
});

let llm: LlmClient;
beforeEach(() => {
  llm = new MockClient();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

test("extracts per document, verifies, then compares in code", async () => {
  const { metrics, ...result } = await analyzeDocuments(llm, "compare revenue", docs);
  expect(result.extractions[0]).toEqual({
    docId: "a",
    name: "a.txt",
    facts: [
      { field: "revenue", value: "100", quote: "revenue: 100", verified: true, position: { start: 13, end: 25 } },
      { field: "owner", value: "Asha", quote: "owner: Asha", verified: true, position: { start: 26, end: 37 } },
    ],
  });
  expect(result.comparisonTable[0]).toEqual({
    field: "annual revenue",
    values: [
      { docId: "a", value: "100" },
      { docId: "b", value: "120" },
    ],
  });
  expect(result.discrepancies).toMatchObject([
    { field: "annual revenue", sources: ["a", "b"], kind: "fact" },
  ]);
  expect(result.missingInformation).toEqual([
    { field: "owner", docId: "b", kind: "interpretation" },
  ]);
  expect(await analyzeDocuments(llm, "compare revenue", docs)).toMatchObject(result);
  expect(metrics).toMatchObject({ inputTokens: 0, costUsd: 0 });
});

test("pass 1 sees one document per call and pass 2 sees no document text", async () => {
  const extract = vi.spyOn(llm, "extractFacts");
  const review = vi.spyOn(llm, "reviewFacts");
  await analyzeDocuments(llm, "x", docs);
  expect(extract.mock.calls.map(([input]) => input.document.id)).toEqual(["a", "b"]);
  expect(review).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(review.mock.calls[0]![0])).not.toContain("SECRET PROSE");
});

test("invented facts are marked unverified and never reach the comparison or pass 2", async () => {
  vi.spyOn(llm, "extractFacts").mockResolvedValueOnce(
    reply({
      docId: "a",
      facts: [
        { field: "revenue", value: "100", quote: "revenue: 100" },
        { field: "revenue", value: "999", quote: "revenue: 999" },
      ],
    }),
  );
  const review = vi.spyOn(llm, "reviewFacts");
  const result = await analyzeDocuments(llm, "x", docs);
  expect(result.extractions[0]!.facts.map((f) => f.verified)).toEqual([true, false]);
  expect(JSON.stringify(review.mock.calls[0]![0])).not.toContain("999");
  expect(JSON.stringify([result.comparisonTable, result.discrepancies])).not.toContain("999");
});

test("document type never reaches the discrepancies or pass 2, which writes the summary", async () => {
  const review = vi.spyOn(llm, "reviewFacts");
  const result = await analyzeDocuments(llm, "x", [
    doc("a", "Document Type: LOAN APPLICATION\nlicence number: 87"),
    doc("b", "document_type: TRADE LICENCE\nlicence number: 78"),
  ]);
  expect(result.discrepancies.map((d) => d.field)).toEqual(["licence number"]);
  const input = review.mock.calls[0]![0];
  expect(input.mismatches.map((m) => m.field)).toEqual(["licence number"]);
  expect(input.documents.map((d) => d.facts.map((f) => f.field))).toEqual([
    ["licence number"],
    ["licence number"],
  ]);
  expect(result.extractions[0]!.facts).toHaveLength(2); // the fact itself is kept
});

test("LLM findings are always interpretations, with evidence from the cited facts", async () => {
  vi.spyOn(llm, "reviewFacts").mockResolvedValue(
    reply({
      summary: "s",
      interpretations: [
        { field: "revenue", description: "maybe a typo", sources: ["a"], factIds: ["d1f1"], kind: "fact" },
      ],
      missingInformation: [],
    }),
  );
  const { discrepancies } = await analyzeDocuments(llm, "x", docs);
  expect(discrepancies.map((d) => d.kind)).toEqual(["fact", "interpretation"]);
  expect(discrepancies[1]!.evidence).toEqual([
    { docId: "a", value: "100", quote: "revenue: 100", position: { start: 13, end: 25 } },
  ]);
});

test("works when no fact could be verified", async () => {
  vi.spyOn(llm, "extractFacts").mockResolvedValue(reply({ docId: "a", facts: [] }));
  const result = await analyzeDocuments(llm, "x", docs.slice(0, 1));
  expect(result.comparisonTable).toEqual([]);
});

test.each<[string, LlmReply, RegExp]>([
  ["broken JSON", reply("{oops"), /Not valid JSON/],
  ["wrong shape", reply({ docId: "a" }), /facts/],
  ["another document's id", reply({ docId: "zzz", facts: [] }), /docId/],
  ["incomplete reply", reply({ docId: "a", facts: [] }, "cut off"), /cut off/],
])("retries once with the error after %s", async (_label, bad, message) => {
  const extract = vi.spyOn(llm, "extractFacts").mockResolvedValueOnce(bad);
  const result = await analyzeDocuments(llm, "x", docs.slice(0, 1));
  expect(result.extractions[0]?.docId).toBe("a");
  expect(result.metrics.inputTokens).toBe(10); // the rejected call still counts
  expect(extract).toHaveBeenCalledTimes(2);
  expect(extract.mock.calls[0]![1]).toBeUndefined();
  expect(extract.mock.calls[1]![1]).toMatch(message);
});

test("never logs or returns the text of an invalid reply", async () => {
  vi.spyOn(llm, "extractFacts").mockResolvedValue(reply("PRIVATE TEXT"));
  const error = await analyzeDocuments(llm, "x", docs.slice(0, 1)).catch((err: unknown) => err);
  expect(error).toMatchObject({ code: "llm_invalid_output", details: "Not valid JSON" });
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("PRIVATE");
});

test("the result schema rejects a source docId that was not uploaded", () => {
  const schema = reviewSchema(z.enum(["a", "b"]), z.enum(["d1f1"]));
  const withSources = (sources: string[]) => ({
    summary: "s",
    interpretations: [{ field: "name", description: "differs", sources, factIds: ["d1f1"] }],
    missingInformation: [],
  });
  expect(schema.safeParse(withSources(["a", "b"])).success).toBe(true);
  const rejected = schema.safeParse(withSources(["a", "not-uploaded"]));
  expect(rejected.error?.issues.map((issue) => issue.path)).toEqual([
    ["interpretations", 0, "sources", 1],
  ]);
});

test("gives a clear error after the second invalid review", async () => {
  const invalid = {
    summary: "s",
    interpretations: [],
    missingInformation: [{ field: "f", docId: "unknown" }],
  };
  const review = vi.spyOn(llm, "reviewFacts").mockResolvedValue(reply(invalid));
  await expect(analyzeDocuments(llm, "x", docs)).rejects.toMatchObject({
    status: 502,
    code: "llm_invalid_output",
    message: expect.stringContaining("reviewing the facts"),
    details: expect.stringContaining("missingInformation"),
  });
  expect(review).toHaveBeenCalledTimes(2);
});

test("does not retry errors that a corrected reply can't fix", async () => {
  const error = new HttpError(503, "llm_rate_limited", "later");
  const extract = vi.spyOn(llm, "extractFacts").mockRejectedValue(error);
  await expect(analyzeDocuments(llm, "x", docs.slice(0, 1))).rejects.toBe(error);
  expect(extract).toHaveBeenCalledTimes(1);
});
