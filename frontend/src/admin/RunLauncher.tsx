import { useEffect, useRef, useState } from "react";
import { startRun, type Overview, type Provider } from "./adminApi";
import { plural } from "./runStats";

const PROVIDER_LABELS: Record<Provider, string> = {
  anthropic: "Claude API (costs money)",
  mock: "Mock (free, checks the pipeline only)",
};

export function RunLauncher({ overview, onStarted }: { overview: Overview; onStarted: () => void }) {
  const { cases, providers, costPerCaseUsd, active } = overview;
  const [caseIds, setCaseIds] = useState<ReadonlySet<string>>(new Set(cases.map(({ id }) => id)));
  const [provider, setProvider] = useState<Provider>(providers[0]!);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const cost = provider === "mock" ? 0 : Math.round(caseIds.size * costPerCaseUsd * 100) / 100;

  useEffect(() => {
    if (confirming) dialog.current?.showModal();
  }, [confirming]);

  function toggle(id: string) {
    const next = new Set(caseIds);
    if (!next.delete(id)) next.add(id);
    setCaseIds(next);
  }

  async function start() {
    dialog.current?.close();
    setError("");
    try {
      await startRun(provider, [...caseIds], cost);
      onStarted();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="panel" aria-labelledby="run-heading">
      <h2 id="run-heading">Run an evaluation</h2>
      <fieldset disabled={active !== null}>
        <legend>Test cases</legend>
        <ul className="case-list">
          {cases.map(({ id, title, documents, discrepancies, traps }) => (
            <li key={id}>
              <label>
                <input type="checkbox" checked={caseIds.has(id)} onChange={() => toggle(id)} />
                <span>
                  {title}
                  <span className="hint">
                    {plural(documents, "document")}, {discrepancies} planted, {plural(traps, "trap")}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="launch">
          <label>
            Run with{" "}
            <select value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
              {providers.map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_LABELS[id]}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="primary"
            disabled={caseIds.size === 0}
            onClick={() => setConfirming(true)}
          >
            Run {plural(caseIds.size, "case")}…
          </button>
        </div>
      </fieldset>
      {!providers.includes("anthropic") && (
        <p className="hint">Real runs need ANTHROPIC_API_KEY in backend/.env.</p>
      )}
      <div role="status">
        {active && (
          <p>
            Running: {active.results.length} of {plural(active.caseIds.length, "case")} done.
          </p>
        )}
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {confirming && (
        <dialog ref={dialog} aria-labelledby="confirm-heading" onClose={() => setConfirming(false)}>
          <h2 id="confirm-heading">Run {plural(caseIds.size, "case")}?</h2>
          {provider === "mock" ? (
            <p>This uses the mock and costs nothing. It will not count towards the averages.</p>
          ) : (
            <p>
              Estimated cost: <strong>about ${cost.toFixed(2)}</strong> (${costPerCaseUsd.toFixed(2)}{" "}
              per case). This calls the real Claude API and cannot be stopped once started.
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" autoFocus onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="button" className="primary" onClick={start}>
              {provider === "mock" ? "Run" : `Run for about $${cost.toFixed(2)}`}
            </button>
          </div>
        </dialog>
      )}
    </section>
  );
}
