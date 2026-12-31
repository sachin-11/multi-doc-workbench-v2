import path from "node:path";
import { createInterface } from "node:readline/promises";
import dotenv from "dotenv";
import { createLlmClient } from "../ai/index.js";
import { BACKEND_ROOT, EVAL_RUNS_DIR, loadConfig } from "../config.js";
import { listCases } from "./cases.js";
import { EvalRunner, estimateCost, type Provider } from "./runner.js";
import type { Finding } from "./score.js";

// Usage: npm run eval                 real LLM, after asking for confirmation
//        npm run eval -- --yes        real LLM, without asking
//        npm run eval -- --mock       offline and free
dotenv.config({ path: path.join(BACKEND_ROOT, ".env"), quiet: true });

const provider: Provider = process.argv.includes("--mock") ? "mock" : "anthropic";
const config = loadConfig({ ...process.env, LLM_PROVIDER: provider });
const caseIds = (await listCases()).map(({ id }) => id);

if (provider === "anthropic" && !process.argv.includes("--yes")) {
  const cost = estimateCost(provider, caseIds.length).toFixed(2);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const question = `Run ${caseIds.length} cases with the real Claude API for about $${cost}? [y/N] `;
  // End of input, as in a script, counts as "no".
  const closed = new Promise<string>((resolve) => prompt.once("close", () => resolve("")));
  const answer = await Promise.race([prompt.question(question), closed]);
  prompt.close();
  if (!/^y(es)?$/i.test(answer.trim())) {
    console.log("\nCancelled. Nothing was sent.");
    process.exit(0);
  }
}

const runner = new EvalRunner(EVAL_RUNS_DIR, () => createLlmClient(config));
const run = await (await runner.start(provider, caseIds)).finished;

const show = ({ field, files }: Finding) => `${field} (${files.join(", ")})`;
const percent = (value: number | null) => (value === null ? "n/a" : `${Math.round(value * 100)}%`);
let passed = true;
let cost = 0;

for (const { caseId, error, score, metrics } of run.results) {
  console.log(`\n${caseId}`);
  if (!score || !metrics) {
    passed = false;
    console.log(`  ERROR  ${error}`);
    continue;
  }
  cost += metrics.costUsd;
  const { found, missed, falsePositives, precision, recall, f1, traps } = score;
  if (missed.length + falsePositives.length > 0 || traps.some((t) => !t.passed)) passed = false;
  console.log(
    `  Found ${found.length} of ${found.length + missed.length} planted discrepancies, ` +
      `${falsePositives.length} false ones. ` +
      `Precision ${percent(precision)}, recall ${percent(recall)}, F1 ${percent(f1)}.`,
  );
  for (const item of missed) console.log(`  MISSED          ${show(item)}`);
  for (const item of falsePositives) console.log(`  FALSE POSITIVE  ${show(item)}`);
  for (const trap of traps) {
    console.log(`  trap ${trap.passed ? "passed" : "FAILED"}  ${trap.description}`);
  }
}
console.log(`\n${run.provider}, about $${cost.toFixed(3)}. Saved as ${run.id}.json`);
if (!passed) process.exitCode = 1;
