import { useEffect, useState } from "react";
import { analyze, listDocuments, uploadDocuments, type Analysis, type DocumentSummary } from "./api";
import { DocumentPanel } from "./DocumentPanel";
import { checkFiles, type RejectedFile } from "./files";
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
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [documentError, setDocumentError] = useState("");
  const [analysisError, setAnalysisError] = useState("");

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

  async function handleAnalyze() {
    setAnalyzing(true);
    setAnalysis(null);
    setAnalysisError("");
    try {
      // List order, so the table's columns match the documents panel.
      const ids = documents.filter((doc) => selected.has(doc.id)).map((doc) => doc.id);
      setAnalysis(await analyze(ids, instruction.trim()));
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

  return (
    <main>
      <header>
        <h1>Multi-Document Workbench</h1>
        <p>Upload documents, ask a question, and see where they agree, conflict or fall short.</p>
      </header>

      <div className="inputs">
        <DocumentPanel
          documents={documents}
          selected={selected}
          rejected={rejected}
          uploading={uploading}
          error={documentError}
          onFiles={handleFiles}
          onToggle={toggle}
        />

        <section aria-labelledby="instruction-heading">
          <h2 id="instruction-heading">Instruction</h2>
          <div className="examples">
            {EXAMPLES.map((example) => (
              <button key={example} type="button" onClick={() => setInstruction(example)}>
                {example}
              </button>
            ))}
          </div>
          <textarea
            aria-labelledby="instruction-heading"
            rows={5}
            maxLength={4000}
            placeholder="What do you want to know about these documents?"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
          />
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={blocker !== "" || analyzing || uploading.length > 0}
              onClick={handleAnalyze}
            >
              {analyzing ? "Analyzing…" : "Analyze"}
            </button>
            <span className="hint">
              {blocker || `${selected.size} document${selected.size === 1 ? "" : "s"} selected`}
            </span>
          </div>
        </section>
      </div>

      <div aria-live="polite">
        {analyzing && (
          <p className="notice">Reading each document, checking quotes, then comparing. This can take a minute.</p>
        )}
        {analysisError && <p className="notice error">{analysisError}</p>}
      </div>
      {analysis && <Results key={analysis.id} analysis={analysis} documents={documents} />}
    </main>
  );
}
