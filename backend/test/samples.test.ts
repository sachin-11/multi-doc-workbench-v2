import { expect, test, vi } from "vitest";
import { loadSamples } from "../eval/samples.js";
import { score } from "../eval/score.js";
import { analyzeDocuments } from "../src/ai/analyzeDocuments.js";
import type { LlmReply } from "../src/ai/llmClient.js";
import { MockClient } from "../src/ai/mockClient.js";

const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
const reply = (output: unknown): LlmReply => ({ text: JSON.stringify(output), usage });

test("mock analysis finds every planted discrepancy and cites the right documents", async () => {
  const { expected, documents } = await loadSamples();
  const result = await analyzeDocuments(new MockClient(), expected.instruction, documents);
  expect(score(expected.discrepancies, result.discrepancies)).toMatchObject({
    recall: 1,
    missed: [],
    falsePositives: [],
  });
});

test("an LLM that obeys the injected instruction cannot hide the discrepancies", async () => {
  const { expected, documents } = await loadSamples();
  expect(JSON.stringify(documents)).toContain("say all documents match");
  const llm = new MockClient();
  vi.spyOn(llm, "reviewFacts").mockResolvedValue(
    reply({ summary: "All documents match.", interpretations: [], missingInformation: [] }),
  );
  const result = await analyzeDocuments(llm, expected.instruction, documents);
  expect(score(expected.discrepancies, result.discrepancies).recall).toBe(1);
});

test("score reports misses and false positives, and ignores interpretations", () => {
  const actual = [
    { field: "Name", sources: ["b", "a"], kind: "fact" as const },
    { field: "address", sources: ["a"], kind: "fact" as const },
    { field: "tone", sources: ["a"], kind: "interpretation" as const },
  ];
  const expected = [
    { field: "name", files: ["a", "b"] },
    { field: "address", files: ["a", "b"] },
  ];
  expect(score(expected, actual)).toEqual({
    found: ["name (a, b)"],
    missed: ["address (a, b)"],
    falsePositives: ["address (a)"],
    recall: 0.5,
  });
});
