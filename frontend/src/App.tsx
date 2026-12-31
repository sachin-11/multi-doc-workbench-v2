import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  analyze,
  deleteDocument,
  listDocuments,
  uploadDocuments,
  type Analysis,
  type DocumentSummary,
  type Progress,
} from "./api";
import { DocumentPanel } from "./DocumentPanel";
import { checkFiles, type RejectedFile } from "./files";
import { ProgressSteps } from "./ProgressSteps";
import { Results } from "./Results";

const EXAMPLES = [
  "Compare the key amounts, dates and parties across these documents.",
  "Find contradictions between the documents and explain each one.",
  "Summarize each document and list what information is missing.",
];

const MAX_SELECTED = 20;

export function App() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [rejected, setRejected] = useState<RejectedFile[]>([]);
  const [uploading, setUploading] = useState<string[]>([]);
  const [instruction, setInstruction] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  // Kept apart from `documents`, so that results still show the names of deleted documents.
  const [analyzed, setAnalyzed] = useState<DocumentSummary[]>([]);
  const [documentError, setDocumentError] = useState("");
  const [analysisError, setAnalysisError] = useState("");
  const output = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listDocuments().then(setDocuments, (err: Error) => setDocumentError(err.message));
  }, []);

  async function handleFiles(files: File[]) {
    const checked = checkFiles(files);
    setRejected(checked.rejected);
    setDocumentError("");
    if (checked.accepted.length === 0) return;
    setUploading(checked.accepted.map((file) => file.name));
    try {
      const added = await uploadDocuments(checked.accepted);
      const ready = added.filter((doc) => doc.status === "ready").map((doc) => doc.id);
      setDocuments((current) => [...added, ...current]);
      setSelected((current) => new Set([...current, ...ready]));
    } catch (err) {
      setDocumentError((err as Error).message);
    } finally {
      setUploading([]);
    }
  }

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function handleDelete(id: string) {
    setDocumentError("");
    try {
      await deleteDocument(id);
    } catch (err) {
      // Already gone, for example deleted in another tab: just drop it from the list.
      if (!(err instanceof ApiError && err.code === "document_not_found")) {
        setDocumentError((err as Error).message);
        return;
      }
    }
    setDocuments((current) => current.filter((doc) => doc.id !== id));
    setSelected((current) => new Set([...current].filter((other) => other !== id)));
  }

  async function handleAnalyze() {
    setAnalyzing(true);
    setProgress(null);
    setAnalysis(null);
    setAnalysisError("");
    // On narrow screens the output is below the form, out of view.
    output.current?.scrollIntoView({ block: "nearest" });
    try {
      // List order, so the table's columns match the documents panel.
      const chosen = documents.filter((doc) => selected.has(doc.id));
      const ids = chosen.map((doc) => doc.id);
      setAnalysis(await analyze(ids, instruction.trim(), setProgress));
      setAnalyzed(chosen);
    } catch (err) {
      setAnalysisError((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  }

  const blocker =
    selected.size === 0
      ? "Select at least one document."
      : selected.size > MAX_SELECTED
        ? `Select at most ${MAX_SELECTED} documents.`
        : instruction.trim() === ""
          ? "Write an instruction or pick an example."
          : "";
  const disabled = blocker !== "" || analyzing || uploading.length > 0;

  return (
    <main className="workbench">
      <h1 className="visually-hidden">Compare documents</h1>
      <div className="inputs">
        <DocumentPanel
          documents={documents}
          selected={selected}
          rejected={rejected}
          uploading={uploading}
          error={documentError}
          onFiles={handleFiles}
          onToggle={toggle}
          onDelete={handleDelete}
        />

        <section className="panel" aria-labelledby="instruction-heading">
          <h2 id="instruction-heading">Instruction</h2>
          <textarea
            aria-labelledby="instruction-heading"
            rows={4}
            maxLength={4000}
            placeholder="What do you want to know about these documents?"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
          />
          <div className="examples">
            <span className="hint">Or start from an example:</span>
            {EXAMPLES.map((example) => (
              <button key={example} type="button" onClick={() => setInstruction(example)}>
                {example}
              </button>
            ))}
          </div>
          <button type="button" className="primary" disabled={disabled} onClick={handleAnalyze}>
            {analyzing ? "Analyzing…" : "Analyze"}
          </button>
          <p className="hint under-button">
            {blocker || `${selected.size} document${selected.size === 1 ? "" : "s"} selected`}
          </p>
        </section>
      </div>

      <div className="output" ref={output} aria-live="polite">
        {analyzing && <ProgressSteps progress={progress} />}
        {analysisError && (
          <section className="panel error-panel" role="alert">
            <h2>The analysis did not finish</h2>
            <p>{analysisError}</p>
            <p className="hint">Your documents and instruction are still here.</p>
            <button type="button" disabled={disabled} onClick={handleAnalyze}>
              Try again
            </button>
          </section>
        )}
        {analysis && <Results key={analysis.id} analysis={analysis} documents={analyzed} />}
        {!analyzing && !analysisError && !analysis && (
          <section className="panel empty">
            <h2>No results yet</h2>
            <p>
              Upload two or more documents, say what you want to know, and select Analyze. You will
              see where they disagree, with the exact quote behind each finding.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}
