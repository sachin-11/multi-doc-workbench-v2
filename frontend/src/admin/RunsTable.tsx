import type { EvalRun } from "./adminApi";
import { dollars, isClean, runStats, seconds } from "./runStats";

interface Props {
  runs: EvalRun[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

export function RunsTable({ runs, selectedId, onSelect }: Props) {
  return (
    <section className="panel" aria-labelledby="runs-heading">
      <h2 id="runs-heading">Runs</h2>
      {runs.length === 0 ? (
        <p className="hint">No runs yet. Start one above.</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Evaluation runs">
          <table className="runs">
            <thead>
              <tr>
                <th scope="col">Started</th>
                <th scope="col">Result</th>
                <th scope="col">With</th>
                <th scope="col">Cases</th>
                <th scope="col">Found</th>
                <th scope="col">Missed</th>
                <th scope="col">False</th>
                <th scope="col">Traps passed</th>
                <th scope="col">Time</th>
                <th scope="col">Cost</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const stats = runStats(run.results);
                const clean = isClean(run);
                return (
                  <tr key={run.id} className={run.id === selectedId ? "selected" : undefined}>
                    <th scope="row">
                      <button
                        type="button"
                        className="link"
                        aria-expanded={run.id === selectedId}
                        onClick={() => onSelect(run.id === selectedId ? null : run.id)}
                      >
                        {new Date(run.startedAt).toLocaleString()}
                      </button>
                    </th>
                    <td>
                      <span className={`outcome ${clean ? "pass" : "fail"}`}>
                        {run.status === "incomplete" ? "Incomplete" : clean ? "Pass" : "Fail"}
                      </span>
                    </td>
                    <td>{run.provider === "mock" ? "Mock" : "Claude"}</td>
                    <td>
                      {run.results.length}
                      {stats.errors > 0 && ` (${stats.errors} failed)`}
                    </td>
                    <td>
                      {stats.found} of {stats.found + stats.missed}
                    </td>
                    <td className={stats.missed > 0 ? "error-text" : undefined}>{stats.missed}</td>
                    <td className={stats.falsePositives > 0 ? "error-text" : undefined}>
                      {stats.falsePositives}
                    </td>
                    <td>
                      {stats.trapsPassed} of {stats.traps}
                    </td>
                    <td>{seconds(stats.durationMs)}</td>
                    <td>{dollars(stats.costUsd)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
