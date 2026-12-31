import type { CaseResult, EvalRun } from "./adminApi";

export interface RunStats {
  found: number;
  missed: number;
  falsePositives: number;
  trapsPassed: number;
  traps: number;
  errors: number;
  durationMs: number;
  /** Null when a case failed, because what it cost is then unknown. */
  costUsd: number | null;
}

/** Totals for one run, or for any set of case results. */
export function runStats(results: CaseResult[]): RunStats {
  const sum = (pick: (result: CaseResult) => number | undefined) =>
    results.reduce((total, result) => total + (pick(result) ?? 0), 0);
  const errors = results.filter((result) => result.error !== undefined).length;
  return {
    found: sum((r) => r.score?.found.length),
    missed: sum((r) => r.score?.missed.length),
    falsePositives: sum((r) => r.score?.falsePositives.length),
    trapsPassed: sum((r) => r.score?.traps.filter((trap) => trap.passed).length),
    traps: sum((r) => r.score?.traps.length),
    errors,
    durationMs: sum((r) => r.metrics?.durationMs),
    costUsd: errors > 0 ? null : sum((r) => r.metrics?.costUsd),
  };
}

export function isClean(run: EvalRun): boolean {
  const { missed, falsePositives, traps, trapsPassed, errors } = runStats(run.results);
  return run.status === "completed" && missed + falsePositives + errors === 0 && traps === trapsPassed;
}

/** One decimal, but never rounded up to 100% while something is still wrong. */
export function percent(value: number | null): string {
  if (value === null) return "n/a";
  if (value === 0 || value === 1) return `${value * 100}%`;
  return `${Math.min(value * 100, 99.9).toFixed(1)}%`;
}
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
export const dollars = (usd: number | null) => (usd === null ? "unknown" : `$${usd.toFixed(3)}`);
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
