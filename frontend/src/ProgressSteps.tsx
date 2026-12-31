import type { Progress } from "./api";

const STEPS = [
  { step: "extract", label: "Extract facts from each document" },
  { step: "verify", label: "Check every quote against its document" },
  { step: "compare", label: "Compare the values" },
  { step: "review", label: "Review and summarise" },
] as const;

/** Shows the steps as the backend reports them. */
export function ProgressSteps({ progress }: { progress: Progress | null }) {
  const current = STEPS.findIndex(({ step }) => step === progress?.step);
  return (
    <section className="panel" aria-labelledby="progress-heading">
      <h2 id="progress-heading">Analyzing</h2>
      <ol className="steps">
        {STEPS.map(({ step, label }, i) => {
          const state = i < current ? "done" : i === current ? "active" : "waiting";
          return (
            <li key={step} className={state} aria-current={state === "active" ? "step" : undefined}>
              <span>
                {label}
                {progress?.step === "extract" && step === "extract" && (
                  <span className="hint">
                    {" "}
                    ({progress.done} of {progress.total} done)
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="hint">This usually takes less than a minute.</p>
    </section>
  );
}
