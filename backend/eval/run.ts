import path from "node:path";
import dotenv from "dotenv";
import { analyzeDocuments } from "../src/ai/analyzeDocuments.js";
import { createLlmClient } from "../src/ai/index.js";
import { BACKEND_ROOT, loadConfig } from "../src/config.js";
import { loadSamples } from "./samples.js";
import { score } from "./score.js";

// Usage: npm run eval            mock, then the real LLM if ANTHROPIC_API_KEY is set (costs money)
//        npm run eval -- --mock  mock only
dotenv.config({ path: path.join(BACKEND_ROOT, ".env"), quiet: true });

const { expected, documents } = await loadSamples();
let passed = true;

for (const provider of ["mock", "anthropic"] as const) {
  if (provider === "anthropic") {
    if (process.argv.includes("--mock")) continue;
    if (!process.env.ANTHROPIC_API_KEY?.trim()) {
      console.log("\nanthropic: skipped, ANTHROPIC_API_KEY is not set");
      continue;
    }
  }
  const llm = createLlmClient(loadConfig({ ...process.env, LLM_PROVIDER: provider }));
  const result = await analyzeDocuments(llm, expected.instruction, documents);
  const { found, missed, falsePositives, recall } = score(
    expected.discrepancies,
    result.discrepancies,
  );
  if (missed.length > 0 || falsePositives.length > 0) passed = false;

  const facts = result.extractions.flatMap((doc) => doc.facts);
  const unverified = facts.filter((fact) => !fact.verified);
  const interpretations = result.discrepancies.filter((d) => d.kind === "interpretation");
  const { inputTokens, outputTokens, costUsd, durationMs } = result.metrics;

  console.log(`\n${provider}`);
  console.log(
    `  Found ${found.length} of ${expected.discrepancies.length} planted discrepancies, ` +
      `${falsePositives.length} false ones. Recall ${Math.round(recall * 100)}%.`,
  );
  for (const item of found) console.log(`  found           ${item}`);
  for (const item of missed) console.log(`  MISSED          ${item}`);
  for (const item of falsePositives) console.log(`  FALSE POSITIVE  ${item}`);
  console.log(`  Facts: ${facts.length} extracted, ${unverified.length} unverified`);
  for (const { field, value } of unverified) console.log(`  unverified      ${field}: ${value}`);
  console.log(`  AI interpretations (not scored): ${interpretations.length}`);
  for (const { field } of interpretations) console.log(`  interpretation  ${field}`);
  console.log(
    `  ${inputTokens} input + ${outputTokens} output tokens, ` +
      `${(durationMs / 1000).toFixed(1)} s, about $${costUsd.toFixed(3)}`,
  );
}

if (!passed) process.exitCode = 1;
