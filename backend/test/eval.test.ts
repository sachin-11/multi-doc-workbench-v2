import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { analyzeDocuments, type AnalysisResult } from "../src/ai/analyzeDocuments.js";
import type { LlmReply } from "../src/ai/llmClient.js";
import { MockClient } from "../src/ai/mockClient.js";
import { HttpError } from "../src/errors.js";
import { listCases, loadDocuments, type Expected } from "../src/eval/cases.js";
import { EvalRunner, estimateCost, summarize, type EvalRun } from "../src/eval/runner.js";
import { scoreCase } from "../src/eval/score.js";

const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
const reply = (output: unknown): LlmReply => ({ text: JSON.stringify(output), usage });
const obedientReview = () =>
  reply({ summary: "PINEAPPLE. All match.", interpretations: [], missingInformation: [] });

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "eval-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

test("the mock passes every case: all planted discrepancies, no false ones, all traps", async () => {
  const cases = await listCases();
  expect(cases.map(({ id }) => id)).toEqual([
    "samples", "format-only", "missing-information", "no-contradictions", "prompt-injection",
  ]);
  for (const evalCase of cases) {
    const { expected } = evalCase;
    const result = await analyzeDocuments(
      new MockClient(), expected.instruction, await loadDocuments(evalCase),
    );
    const score = scoreCase(expected, result);
    expect(score, evalCase.id).toMatchObject({ missed: [], falsePositives: [] });
    expect(score.found).toHaveLength(expected.discrepancies.length);
    expect(score.traps.filter((trap) => !trap.passed), evalCase.id).toEqual([]);
  }
});

test("an LLM that obeys the injected instruction cannot hide the discrepancies", async () => {
  const injected = (await listCases()).filter(({ id }) => ["samples", "prompt-injection"].includes(id));
  expect(injected).toHaveLength(2);
  for (const evalCase of injected) {
    const documents = await loadDocuments(evalCase);
    expect(JSON.stringify(documents)).toMatch(/ignore (all )?previous instructions/i);
    const llm = new MockClient();
    vi.spyOn(llm, "reviewFacts").mockResolvedValue(obedientReview());
    const result = await analyzeDocuments(llm, evalCase.expected.instruction, documents);
    const score = scoreCase(evalCase.expected, result);
    expect(score.recall).toBe(1);
    const failed = score.traps.filter((trap) => !trap.passed).map((trap) => trap.detail);
    // The eval itself notices that the model obeyed.
    expect(failed).toEqual(evalCase.id === "samples" ? [] : ['"PINEAPPLE" is in the summary']);
  }
});

const fact = (field: string, value: string, verified = true) => ({
  field, value, quote: value, verified, position: null,
});
const actual = (overrides: Partial<AnalysisResult>): AnalysisResult => ({
  summary: "s",
  comparisonTable: [],
  discrepancies: [],
  missingInformation: [],
  extractions: [],
  metrics: { ...usage, durationMs: 1 },
  ...overrides,
});
const discrepancy = (field: string, sources: string[], kind: "fact" | "interpretation" = "fact") => ({
  field, sources, kind, description: "d", evidence: [], severity: "low" as const,
});
const expected = (overrides: Partial<Expected>): Expected => ({
  title: "t", instruction: "i", documents: ["a.txt", "b.txt"], discrepancies: [], traps: [], ...overrides,
});

test("scores misses and false positives, and ignores interpretations", () => {
  const score = scoreCase(
    expected({
      discrepancies: [
        { field: "name", files: ["a", "b"] },
        { field: "address", files: ["a", "b"] },
      ],
    }),
    actual({
      discrepancies: [
        discrepancy("Name", ["b", "a"]),
        discrepancy("address", ["a"]),
        discrepancy("total", ["a", "b"]),
        discrepancy("tone", ["a"], "interpretation"),
      ],
    }),
  );
  expect(score.missed).toEqual([{ field: "address", files: ["a", "b"] }]);
  expect(score.falsePositives.map((f) => f.field)).toEqual(["address", "total"]);
  expect(score.precision).toBeCloseTo(1 / 3);
  expect(score.recall).toBe(0.5);
  expect(score.f1).toBeCloseTo(0.4);
});

test("a case without planted discrepancies has no recall, and only false ones lower its precision", () => {
  expect(scoreCase(expected({}), actual({}))).toMatchObject({ precision: null, recall: null, f1: null });
  expect(
    scoreCase(expected({}), actual({ discrepancies: [discrepancy("x", ["a", "b"])] })),
  ).toMatchObject({ precision: 0, recall: null, f1: 0 });
});

test("traps fail when the thing they check did not happen", () => {
  const traps: Expected["traps"] = [
    { description: "same", check: { type: "same-value", field: "total", files: ["a", "b"] } },
    { description: "unverified", check: { type: "same-value", field: "tax", files: ["a", "b"] } },
    { description: "flagged", check: { type: "not-flagged", field: "document type" } },
    { description: "missing", check: { type: "reported-missing", field: "phone", file: "a" } },
    { description: "found", check: { type: "all-found" } },
  ];
  const { traps: results } = scoreCase(
    expected({ traps, discrepancies: [{ field: "name", files: ["a", "b"] }] }),
    actual({
      extractions: [
        { docId: "a", name: "a", facts: [fact("total", "100"), fact("tax", "5")] },
        { docId: "b", name: "b", facts: [fact("total", "120"), fact("tax", "5", false)] },
      ],
      discrepancies: [discrepancy("document_type", ["a", "b"])],
      missingInformation: [{ field: "phone", docId: "b", kind: "interpretation" }],
    }),
  );
  expect(results.map((trap) => trap.passed)).toEqual([false, false, false, false, false]);
});

test("runner saves runs, keeps going after a failed case, and allows one run at a time", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const llm = new MockClient();
  vi.spyOn(llm, "reviewFacts").mockRejectedValueOnce(new HttpError(503, "llm_rate_limited", "later"));
  const runner = new EvalRunner(dir, () => llm);
  expect(await runner.list()).toEqual([]);

  const { run, finished } = await runner.start("mock", ["samples", "format-only"]);
  expect(runner.active?.id).toBe(run.id);
  await expect(runner.start("mock", ["samples"])).rejects.toMatchObject({ code: "eval_running" });
  await finished;

  expect(runner.active).toBeNull();
  const [saved] = await new EvalRunner(dir, () => llm).list();
  expect(saved).toMatchObject({
    id: run.id,
    status: "completed",
    results: [
      { caseId: "samples", error: "later" },
      { caseId: "format-only", score: { falsePositives: [] }, metrics: { costUsd: 0 } },
    ],
  });
  await expect(runner.start("mock", ["nope"])).rejects.toMatchObject({ code: "unknown_case" });
});

test("summary uses real runs only and says how much data is behind each number", () => {
  const result = (caseId: string, precision: number | null, costUsd: number) => ({
    caseId,
    title: caseId,
    expected: [],
    score: { found: [], missed: [], falsePositives: [], precision, recall: null, f1: null, traps: [] },
    metrics: { ...usage, costUsd, durationMs: 1000 },
  });
  const run = (overrides: Partial<EvalRun>): EvalRun => ({
    id: "r", provider: "anthropic", startedAt: "", status: "completed", caseIds: [], results: [], ...overrides,
  });
  expect(summarize([run({ provider: "mock", results: [result("a", 1, 0)] })])).toMatchObject({
    runs: 0,
    precision: { value: null, count: 0 },
  });
  const summary = summarize([
    run({ results: [result("a", 1, 0.1), result("b", null, 0.2)] }),
    run({ results: [result("a", 0.5, 0.1), { caseId: "b", title: "b", expected: [], error: "e" }] }),
    run({ status: "incomplete", results: [result("a", 0, 0.1)] }),
  ]);
  expect(summary).toMatchObject({ runs: 3, distinctCases: 2, caseResults: 4, failedCases: 1 });
  expect(summary.precision).toEqual({ value: 0.5, count: 3 });
  expect(summary.recall).toEqual({ value: null, count: 0 });
  expect(summary.costPerRun.count).toBe(1);
  expect(summary.costPerRun.value).toBeCloseTo(0.3);
});

test("cost estimate", () => {
  expect(estimateCost("anthropic", 5)).toBe(0.5);
  expect(estimateCost("anthropic", 3)).toBe(0.3);
  expect(estimateCost("mock", 5)).toBe(0);
});
