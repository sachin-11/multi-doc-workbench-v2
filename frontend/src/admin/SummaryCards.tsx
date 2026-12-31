import type { Average, Overview } from "./adminApi";
import { dollars, percent, plural, seconds } from "./runStats";

export function SummaryCards({ summary }: { summary: Overview["summary"] }) {
  if (summary.runs === 0) {
    return (
      <section className="panel empty">
        <h2>No measurements yet</h2>
        <p>
          Averages appear after the first run with the real Claude API. Mock runs are listed below,
          but never counted here.
        </p>
      </section>
    );
  }
  const card = (label: string, { value, count }: Average, show: (value: number) => string, of: string) => (
    <div className="card">
      <dt>{label}</dt>
      <dd>
        <span className="figure">{value === null ? "n/a" : show(value)}</span>
        <span className="hint">
          {value === null ? "nothing to measure yet" : `average of ${plural(count, of)}`}
        </span>
      </dd>
    </div>
  );
  return (
    <section aria-label="Averages">
      <dl className="cards">
        {card("Precision", summary.precision, percent, "case result")}
        {card("Recall", summary.recall, percent, "case result")}
        {card("F1", summary.f1, percent, "case result")}
        {card("Time per case", summary.latencyMs, seconds, "case result")}
        {card("Cost per run", summary.costPerRun, dollars, "complete run")}
      </dl>
      <p className="hint">
        Based on {plural(summary.runs, "real Claude run")} covering{" "}
        {plural(summary.distinctCases, "different case")}, {plural(summary.caseResults, "case result")}{" "}
        in total
        {summary.failedCases > 0 && `, plus ${plural(summary.failedCases, "case")} that failed to run`}.
        Cases with nothing planted have no recall, so they are left out of that average.
      </p>
    </section>
  );
}
