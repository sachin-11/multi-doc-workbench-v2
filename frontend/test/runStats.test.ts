import { expect, test } from "vitest";
import type { CaseResult, EvalRun } from "../src/admin/adminApi";
import { isClean, percent, runStats } from "../src/admin/runStats";

const finding = { field: "name", files: ["a", "b"] };
const result = (score: Partial<CaseResult["score"]>): CaseResult => ({
  caseId: "c",
  title: "c",
  expected: [],
  score: { found: [finding], missed: [], falsePositives: [], precision: 1, recall: 1, f1: 1, traps: [], ...score },
  metrics: { inputTokens: 1, outputTokens: 1, costUsd: 0.1, durationMs: 1000 },
});
const run = (results: CaseResult[], status: EvalRun["status"] = "completed"): EvalRun => ({
  id: "r", provider: "mock", startedAt: "", caseIds: [], status, results,
});

test("adds up a run, and leaves the cost unknown when a case failed", () => {
  const results = [result({}), result({ missed: [finding], traps: [{ description: "", detail: "", passed: false }] })];
  expect(runStats(results)).toMatchObject({ found: 2, missed: 1, traps: 1, trapsPassed: 0, costUsd: 0.2, durationMs: 2000 });
  expect(runStats([...results, { caseId: "d", title: "d", expected: [], error: "x" }])).toMatchObject({ errors: 1, costUsd: null });
});

test("a run passes only when it is complete and nothing went wrong", () => {
  expect(isClean(run([result({})]))).toBe(true);
  expect(isClean(run([result({})], "incomplete"))).toBe(false);
  expect(isClean(run([result({ falsePositives: [finding] })]))).toBe(false);
  expect(isClean(run([result({ traps: [{ description: "", detail: "", passed: false }] })]))).toBe(false);
});

test("percent never rounds up to 100%", () => {
  expect([null, 0, 1, 2 / 3, 0.9996].map(percent)).toEqual(["n/a", "0%", "100%", "66.7%", "99.9%"]);
});
