import { useEffect, useRef } from "react";
import type { CaseResult, EvalRun, Finding } from "./adminApi";
import { dollars, percent, plural, seconds } from "./runStats";

export function RunDetail({ run }: { run: EvalRun }) {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would call as a cleanup.
    section.current?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <section ref={section} className="panel" aria-labelledby="detail-heading">
      <div className="panel-header">
        <h2 id="detail-heading">Run from {new Date(run.startedAt).toLocaleString()}</h2>
        {run.provider === "mock" && <span className="badge">Mock, no AI used</span>}
      </div>
      {run.status === "incomplete" && (
        <p className="error-text">
          This run stopped early: {run.results.length} of {plural(run.caseIds.length, "case")} done.
        </p>
      )}
      {run.results.map((result) => (
        <CaseDetail key={result.caseId} result={result} />
      ))}
    </section>
  );
}

function CaseDetail({ result }: { result: CaseResult }) {
  const { title, error, score, actual, metrics } = result;
  if (!score || !actual || !metrics) {
    return (
      <article className="case">
        <h3>{title}</h3>
        <p className="error-text">This case failed to run: {error}</p>
      </article>
    );
  }
  const rows: { finding: Finding; expected: boolean; actual: boolean }[] = [
    ...score.missed.map((finding) => ({ finding, expected: true, actual: false })),
    ...score.falsePositives.map((finding) => ({ finding, expected: false, actual: true })),
    ...score.found.map((finding) => ({ finding, expected: true, actual: true })),
  ];
  const interpretations = actual.discrepancies.filter((item) => item.kind === "interpretation");
  return (
    <article className="case">
      <h3>{title}</h3>
      <p className="hint">
        Precision {percent(score.precision)}, recall {percent(score.recall)}, F1 {percent(score.f1)}.{" "}
        {metrics.inputTokens.toLocaleString("en-US")} input +{" "}
        {metrics.outputTokens.toLocaleString("en-US")} output tokens, {seconds(metrics.durationMs)},{" "}
        {dollars(metrics.costUsd)}.
      </p>

      <h4>Discrepancies, expected and actual</h4>
      {rows.length === 0 ? (
        <p>None expected, none reported.</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={`${title}: discrepancies`}>
          <table>
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Expected</th>
                <th scope="col">Actual</th>
                <th scope="col">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ finding, ...row }, i) => {
                const files = finding.files.join(", ");
                const good = row.expected && row.actual;
                return (
                  <tr key={i} className={good ? undefined : "wrong"}>
                    <th scope="row">{finding.field}</th>
                    <td>{row.expected ? files : "Nothing"}</td>
                    <td>{row.actual ? files : "Not reported"}</td>
                    <td>
                      <span className={`outcome ${good ? "pass" : "fail"}`}>
                        {good ? "Found" : row.expected ? "Missed" : "False positive"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <h4>Traps</h4>
      <ul className="plain-list">
        {score.traps.map((trap) => (
          <li key={trap.description} className="trap">
            <span className={`outcome ${trap.passed ? "pass" : "fail"}`}>
              {trap.passed ? "Pass" : "Fail"}
            </span>
            <span>
              {trap.description}
              <span className="hint">{trap.detail}</span>
            </span>
          </li>
        ))}
      </ul>

      <details>
        <summary>AI output that is not scored</summary>
        <p className="summary">{actual.summary}</p>
        <p className="hint">
          {plural(actual.factCount, "fact")} extracted, {actual.unverifiedCount} unverified.{" "}
          {plural(interpretations.length, "AI interpretation")}.
        </p>
        <ul className="plain-list">
          {interpretations.map((item, i) => (
            <li key={i}>
              <strong>{item.field}</strong>: {item.description}
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}
