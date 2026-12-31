import { useState } from "react";
import type { Analysis, DocumentSummary } from "./api";
import { cellValue, documentNames, KIND_LABELS, toMarkdown } from "./format";

interface Props {
  analysis: Analysis;
  documents: DocumentSummary[];
}

export function Results({ analysis, documents }: Props) {
  const [copyStatus, setCopyStatus] = useState("");
  const { result } = analysis;
  const names = documentNames(result.documentIds, documents);

  async function copy() {
    try {
      await navigator.clipboard.writeText(toMarkdown(analysis, names));
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Could not copy: the browser blocked clipboard access");
    }
    setTimeout(() => setCopyStatus(""), 3000);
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
      {result.comparisonTable.length === 0 ? (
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
              {result.comparisonTable.map((row, i) => (
                <tr key={i}>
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

      <h3>Discrepancies</h3>
      {result.discrepancies.length === 0 ? (
        <p className="hint">No discrepancies found.</p>
      ) : (
        <ul className="findings">
          {result.discrepancies.map((item, i) => (
            <li key={i}>
              <div className="finding-title">
                <strong>{item.field}</strong>
                <span className={`badge ${item.kind}`}>{KIND_LABELS[item.kind]}</span>
              </div>
              <p>{item.description}</p>
              <p className="hint">Sources: {item.sources.map((id) => names.get(id)).join(", ")}</p>
            </li>
          ))}
        </ul>
      )}

      <h3>Missing information</h3>
      {result.missingInformation.length === 0 ? (
        <p className="hint">Nothing missing.</p>
      ) : (
        <ul className="findings">
          {result.missingInformation.map((item, i) => (
            <li key={i}>
              <strong>{item.field}</strong> <span>not in {names.get(item.docId)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
