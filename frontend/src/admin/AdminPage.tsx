import { useCallback, useEffect, useState, type FormEvent } from "react";
import Markdown from "react-markdown";
import { ApiError } from "../api";
import { getChallenges, getOverview, getSession, signIn, signOut, type Overview } from "./adminApi";
import { RunDetail } from "./RunDetail";
import { RunLauncher } from "./RunLauncher";
import { RunsTable } from "./RunsTable";
import { SummaryCards } from "./SummaryCards";

type Access = "checking" | "signed-out" | "signed-in" | "off" | "error";

export function AdminPage() {
  const [access, setAccess] = useState<Access>("checking");
  const [error, setError] = useState("");

  const handleError = useCallback((err: unknown) => {
    const { code, message } = err as ApiError;
    setError(message);
    if (code === "not_signed_in") setAccess("signed-out");
    else setAccess(code === "admin_disabled" ? "off" : "error");
  }, []);
  const check = useCallback(() => {
    setAccess("checking");
    getSession().then(({ signedIn }) => {
      setError("");
      setAccess(signedIn ? "signed-in" : "signed-out");
    }, handleError);
  }, [handleError]);
  useEffect(check, [check]);

  return (
    <main className="admin">
      <div className="panel-header">
        <h1>Evaluation</h1>
        {access === "signed-in" && (
          <button
            type="button"
            className="push"
            onClick={() => signOut().then(() => setAccess("signed-out"), handleError)}
          >
            Sign out
          </button>
        )}
      </div>
      {access === "checking" && <p className="hint">Loading…</p>}
      {(access === "off" || access === "error") && (
        <section className="panel empty">
          <h2>{access === "off" ? "The admin panel is off" : "Could not load the admin panel"}</h2>
          <p>{error}</p>
          <button type="button" onClick={check}>
            Try again
          </button>
        </section>
      )}
      {access === "signed-out" && <SignIn onSignedIn={() => setAccess("signed-in")} />}
      {access === "signed-in" && <Dashboard onError={handleError} />}
    </main>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signIn(password);
      onSignedIn();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="panel sign-in" onSubmit={submit}>
      <h2>Sign in</h2>
      <label htmlFor="password">Admin password</label>
      <input
        id="password"
        type="password"
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary" disabled={password === "" || busy}>
        Sign in
      </button>
    </form>
  );
}

function Dashboard({ onError }: { onError: (err: unknown) => void }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [challenges, setChallenges] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const refresh = useCallback(() => getOverview().then(setOverview, onError), [onError]);
  useEffect(() => {
    void refresh();
    getChallenges().then(({ markdown }) => setChallenges(markdown), onError);
  }, [refresh, onError]);

  const running = overview?.active != null;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(refresh, 1500);
    return () => clearInterval(timer);
  }, [running, refresh]);

  if (!overview) return <p className="hint">Loading…</p>;
  const selected = overview.runs.find((run) => run.id === selectedId);

  return (
    <>
      <SummaryCards summary={overview.summary} />
      <RunLauncher overview={overview} onStarted={refresh} />
      <RunsTable runs={overview.runs} selectedId={selectedId} onSelect={setSelectedId} />
      {selected && <RunDetail key={selected.id} run={selected} />}
      <section className="panel" aria-labelledby="challenges-heading">
        <h2 id="challenges-heading">Challenges</h2>
        <p className="hint">
          Edit <code>docs/challenges.md</code> to change this section.
        </p>
        {challenges === "" && <p>No challenges have been written down yet.</p>}
        {challenges && (
          <div className="prose">
            <Markdown>{challenges}</Markdown>
          </div>
        )}
      </section>
    </>
  );
}
