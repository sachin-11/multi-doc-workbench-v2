import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { analyzeDocuments, type AnalysisResult } from "../ai/analyzeDocuments.js";
import type { LlmClient } from "../ai/llmClient.js";
import { HttpError } from "../errors.js";
import { listCases, loadDocuments, type EvalCase, type Expected } from "./cases.js";
import { scoreCase, type Score } from "./score.js";

export type Provider = "mock" | "anthropic";

/** Rough figure for the confirmation prompt. Real costs are recorded from token usage. */
const ESTIMATED_USD_PER_CASE = 0.1;

export interface CaseResult {
  caseId: string;
  title: string;
  expected: Expected["discrepancies"];
  /** Set instead of the fields below when the analysis failed. Its cost is then unknown. */
  error?: string;
  score?: Score;
  actual?: Pick<AnalysisResult, "summary" | "discrepancies" | "missingInformation"> & {
    factCount: number;
    unverifiedCount: number;
  };
  metrics?: AnalysisResult["metrics"];
}

export interface EvalRun {
  id: string;
  provider: Provider;
  startedAt: string;
  /** "incomplete" in a file means that the process stopped during the run. */
  status: "incomplete" | "completed";
  caseIds: string[];
  results: CaseResult[];
}

export interface Average {
  value: number | null;
  /** How many case results (or runs, for costPerRun) the value is based on. */
  count: number;
}

export interface Summary {
  runs: number;
  distinctCases: number;
  caseResults: number;
  failedCases: number;
  precision: Average;
  recall: Average;
  f1: Average;
  latencyMs: Average;
  costPerRun: Average;
}

export function estimateCost(provider: Provider, caseCount: number): number {
  return provider === "mock" ? 0 : Math.round(caseCount * ESTIMATED_USD_PER_CASE * 100) / 100;
}

/** Runs evaluations one at a time and keeps each run as a JSON file in dir. */
export class EvalRunner {
  #active: EvalRun | null = null;

  constructor(
    private readonly dir: string,
    private readonly createClient: (provider: Provider) => LlmClient,
  ) {}

  /** The run in progress, or null. */
  get active(): EvalRun | null {
    return this.#active;
  }

  /** Resolves once the run has started; `finished` resolves when it is done. */
  async start(
    provider: Provider,
    caseIds: string[],
  ): Promise<{ run: EvalRun; finished: Promise<EvalRun> }> {
    if (this.#active) throw alreadyRunning();
    const cases = (await listCases()).filter(({ id }) => caseIds.includes(id));
    if (cases.length !== new Set(caseIds).size) {
      throw new HttpError(400, "unknown_case", "Some evaluation cases do not exist");
    }
    const llm = this.createClient(provider);
    if (this.#active) throw alreadyRunning(); // another request may have won during the await
    const run: EvalRun = {
      id: randomUUID(),
      provider,
      startedAt: new Date().toISOString(),
      status: "incomplete",
      caseIds: cases.map(({ id }) => id),
      results: [],
    };
    this.#active = run;
    return { run, finished: this.#execute(run, cases, llm) };
  }

  async #execute(run: EvalRun, cases: EvalCase[], llm: LlmClient): Promise<EvalRun> {
    try {
      for (const evalCase of cases) {
        run.results.push(await runCase(evalCase, llm));
        await this.#save(run); // after every case, so that paid results survive a crash
      }
      run.status = "completed";
      await this.#save(run);
      return run;
    } finally {
      this.#active = null;
    }
  }

  async #save(run: EvalRun): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${run.id}.json`);
    await fs.writeFile(`${file}.tmp`, JSON.stringify(run, null, 2));
    await fs.rename(`${file}.tmp`, file);
  }

  /** Saved runs, newest first. */
  async list(): Promise<EvalRun[]> {
    const names = await fs.readdir(this.dir).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return [];
      throw err;
    });
    const runs = await Promise.all(
      names
        .filter((name) => name.endsWith(".json"))
        .map(async (name) => {
          return JSON.parse(await fs.readFile(path.join(this.dir, name), "utf8")) as EvalRun;
        }),
    );
    return runs
      .filter((run) => run.id !== this.#active?.id)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
}

const alreadyRunning = () =>
  new HttpError(409, "eval_running", "An evaluation is already running. Wait for it to finish.");

async function runCase(evalCase: EvalCase, llm: LlmClient): Promise<CaseResult> {
  const { id, expected } = evalCase;
  const base = { caseId: id, title: expected.title, expected: expected.discrepancies };
  try {
    const documents = await loadDocuments(evalCase);
    const result = await analyzeDocuments(llm, expected.instruction, documents);
    const facts = result.extractions.flatMap((doc) => doc.facts);
    return {
      ...base,
      score: scoreCase(expected, result),
      actual: {
        summary: result.summary,
        discrepancies: result.discrepancies,
        missingInformation: result.missingInformation,
        factCount: facts.length,
        unverifiedCount: facts.filter((fact) => !fact.verified).length,
      },
      metrics: result.metrics,
    };
  } catch (err) {
    console.error(`Evaluation case ${id} failed:`, err);
    return { ...base, error: err instanceof HttpError ? err.message : "The case could not be run" };
  }
}

/** Averages over real LLM runs only. Mock runs say nothing about quality, speed or cost. */
export function summarize(runs: EvalRun[]): Summary {
  const real = runs.filter((run) => run.provider === "anthropic" && run.results.length > 0);
  const results = real.flatMap((run) => run.results);
  const scored = results.filter((result) => result.score);
  // A run with a failed case has an unknown cost, and a stopped run is not a whole one.
  const costed = real.filter(
    (run) => run.status === "completed" && run.results.every((result) => result.metrics),
  );
  return {
    runs: real.length,
    distinctCases: new Set(results.map((result) => result.caseId)).size,
    caseResults: scored.length,
    failedCases: results.length - scored.length,
    precision: average(scored.map((result) => result.score!.precision)),
    recall: average(scored.map((result) => result.score!.recall)),
    f1: average(scored.map((result) => result.score!.f1)),
    latencyMs: average(scored.map((result) => result.metrics!.durationMs)),
    costPerRun: average(
      costed.map((run) => run.results.reduce((sum, result) => sum + result.metrics!.costUsd, 0)),
    ),
  };
}

function average(values: (number | null)[]): Average {
  const defined = values.filter((value) => value !== null);
  const sum = defined.reduce((total, value) => total + value, 0);
  return { value: defined.length === 0 ? null : sum / defined.length, count: defined.length };
}
