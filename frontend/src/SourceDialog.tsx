import { useEffect, useRef, useState } from "react";
import { getDocumentText, type Evidence } from "./api";

// Enough surrounding text to read the quote in context without rendering a huge document.
const CONTEXT_CHARS = 5000;

export interface SourceView {
  docId: string;
  name: string;
  /** The facts from this document that the finding is based on. */
  evidence: Evidence[];
}

export function SourceDialog({ source, onClose }: { source: SourceView; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    getDocumentText(source.docId).then(setText, (err: Error) => setError(err.message));
  }, [source.docId]);
  useEffect(() => {
    dialog.current?.querySelector("mark")?.scrollIntoView({ block: "center" });
  }, [text]);

  return (
    <dialog ref={dialog} className="wide" aria-labelledby="source-heading" onClose={onClose}>
      <div className="panel-header">
        <h2 id="source-heading">{source.name}</h2>
        <button type="button" className="push" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
      {source.evidence.length === 0 && (
        <p className="hint">No specific quote is linked to this finding.</p>
      )}
      {error && <p className="error-text">{error}</p>}
      {text === null && !error && <p className="hint">Loading…</p>}
      {text !== null && <pre tabIndex={0}>{highlight(text, source.evidence)}</pre>}
    </dialog>
  );
}

function highlight(text: string, evidence: Evidence[]) {
  const ranges = evidence
    .flatMap(({ position }) => (position ? [position] : []))
    .sort((a, b) => a.start - b.start);
  const from = Math.max(0, (ranges[0]?.start ?? 0) - CONTEXT_CHARS);
  const to = Math.min(text.length, (ranges.at(-1)?.end ?? 0) + CONTEXT_CHARS);

  const parts: React.ReactNode[] = [from > 0 && "…"];
  let at = from;
  for (const { start, end } of ranges) {
    if (end <= at) continue; // already inside the previous highlight
    parts.push(text.slice(at, Math.max(at, start)));
    parts.push(<mark key={start}>{text.slice(Math.max(at, start), end)}</mark>);
    at = end;
  }
  parts.push(text.slice(at, to), to < text.length && "…");
  return parts;
}
