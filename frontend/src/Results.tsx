import { useState } from "react";
import type { Analysis, DocumentSummary, Evidence } from "./api";
import {
  cellValue,
  documentNames,
  formatMetrics,
  KIND_LABELS,
  toMarkdown,
  unverifiedFacts,
} from "./format";
import { SourceDialog, type SourceView } from "./SourceDialog";

interface Props {
  analysis: Analysis;
  documents: DocumentSummary[];
}

export function Results({ analysis, documents }: Props) {
  const [copyStatus, setCopyStatus] = useState("");
  const [source, setSource] = useState<SourceView | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { result } = analysis;
  const names = documentNames(result.documentIds, documents);
  const unverified = unverifiedFacts(result);

  // Fields that only one document states can't be compared, so they start out hidden.
  const shared = result.comparisonTable.filter((row) => row.values.length > 1);
  const rows = showAll || shared.length === 0 ? result.comparisonTable : shared;
  const hiddenCount = result.comparisonTable.length - rows.length;

  async function copy() {
    try {
      await navigator.clipboard.writeText(toMarkdown(analysis, names));
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Could not copy: the browser blocked clipboard access");
    }
    setTimeout(() => setCopyStatus(""), 3000);
  }

  function sourceButton(docId: string, evidence: Evidence[]) {
    const name = names.get(docId) ?? docId;
    const own = evidence.filter((item) => item.docId === docId);
    return (
      <button
        key={docId}
        type="button"
        className="link"
        onClick={() => setSource({ docId, name, evidence: own })}
      >
        {name}
      </button>
    );
  }

  return (
    <section className="results" aria-labelledby="results-heading">
      <div className="results-header">
        <h2 id="results-heading">Results</h2>
        {result.provider === "mock" && <span className="badge">Mock data, no AI used</span>}
        <span className="hint" role="status">
          {copyStatus}
        </span>
        <button type="button" onClick={copy}>
          Copy as Markdown
        </button>
      </div>

      <h3>Summary</h3>
      <p className="summary">{result.summary}</p>

      <h3>Comparison</h3>
      {rows.length === 0 ? (
        <p className="hint">Nothing to compare.</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Comparison table">
          <table>
            <thead>
              <tr>
                <th scope="col">Field</th>
                {result.documentIds.map((id) => (
                  <th key={id} scope="col">
                    {names.get(id)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.field}>
                  <th scope="row">{row.field}</th>
                  {result.documentIds.map((id) => (
                    <td key={id}>{cellValue(row, id) ?? <span className="hint">—</span>}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hiddenCount > 0 && (
        <button type="button" className="link" onClick={() => setShowAll(true)}>
          Show {hiddenCount} more found in only one document
        </button>
      )}

      <h3>Discrepancies</h3>
      <p className="hint">Select a source to see the quote in its document.</p>
      {result.discrepancies.length === 0 ? (
        <p>No discrepancies found.</p>
      ) : (
        <ul className="findings">
          {result.discrepancies.map((item, i) => (
            <li key={i}>
              <div className="finding-title">
                <strong>{item.field}</strong>
                <span className={`badge ${item.kind}`}>{KIND_LABELS[item.kind]}</span>
              </div>
              <p>{item.description}</p>
              <p className="sources">
                Sources: {item.sources.map((id) => sourceButton(id, item.evidence))}
              </p>
            </li>
          ))}
        </ul>
      )}

      <h3 className="finding-title">
        Missing information
        <span className="badge interpretation">{KIND_LABELS.interpretation}</span>
      </h3>
      {result.missingInformation.length === 0 ? (
        <p className="hint">Nothing missing.</p>
      ) : (
        <ul className="findings compact">
          {result.missingInformation.map((item, i) => (
            <li key={i}>
              <strong>{item.field}</strong> <span>not in {names.get(item.docId)}</span>
            </li>
          ))}
        </ul>
      )}

      {unverified.length > 0 && (
        <>
          <h3 className="finding-title">
            Unverified <span className="badge unverified">Not used in the comparison</span>
          </h3>
          <p className="hint">
            The AI reported these, but its quote or value could not be found in the document.
          </p>
          <ul className="findings">
            {unverified.map((fact, i) => (
              <li key={i}>
                <strong>{fact.field}</strong> {fact.value}
                <p>Claimed quote: “{fact.quote}”</p>
                <p className="sources">
                  Document: {sourceButton(fact.docId, fact.position ? [fact] : [])}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="metrics hint">{formatMetrics(result)}</p>
      {source && <SourceDialog source={source} onClose={() => setSource(null)} />}
    </section>
  );
}
