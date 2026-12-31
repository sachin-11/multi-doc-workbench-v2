import type { Analysis, AnalysisResult, Discrepancy, DocumentSummary, Evidence } from "./api";

export const KIND_LABELS = { fact: "Extracted fact", interpretation: "AI interpretation" } as const;

export const SEVERITY_LABELS = { high: "High", medium: "Medium", low: "Low" } as const;

/** Most severe first; equally severe ones keep their order. */
export function bySeverity(items: Discrepancy[]): Discrepancy[] {
  const rank = { high: 0, medium: 1, low: 2 };
  return [...items].sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/** Facts whose quote or value could not be found in the document. */
export function unverifiedFacts(result: AnalysisResult): (Evidence & { field: string })[] {
  return result.extractions.flatMap(({ docId, facts }) =>
    facts.filter((fact) => !fact.verified).map((fact) => ({ ...fact, docId })),
  );
}

export function formatMetrics({ metrics, provider }: AnalysisResult): string {
  const seconds = `${(metrics.durationMs / 1000).toFixed(1)} s`;
  if (provider === "mock") return `${seconds}, no tokens used`;
  const count = (n: number) => n.toLocaleString("en-US");
  const { inputTokens, outputTokens, costUsd } = metrics;
  return `${count(inputTokens)} input + ${count(outputTokens)} output tokens, ${seconds}, about $${costUsd.toFixed(3)}`;
}

/** Maps document ids to names, numbering repeats so that columns stay distinguishable. */
export function documentNames(ids: string[], documents: DocumentSummary[]): Map<string, string> {
  const seen = new Map<string, number>();
  return new Map(
    ids.map((id) => {
      const name = documents.find((doc) => doc.id === id)?.original_name ?? id;
      const count = (seen.get(name) ?? 0) + 1;
      seen.set(name, count);
      return [id, count === 1 ? name : `${name} (${count})`];
    }),
  );
}

/** A row's value for one document, or undefined when the document doesn't state it. */
export function cellValue(
  row: Analysis["result"]["comparisonTable"][number],
  docId: string,
): string | undefined {
  const values = row.values.filter((v) => v.docId === docId).map((v) => v.value);
  return values.length > 0 ? values.join("; ") : undefined;
}

export function toMarkdown({ instruction, result }: Analysis, names: Map<string, string>): string {
  const name = (id: string) => inline(names.get(id) ?? id);
  const row = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const list = (items: string[]) => (items.length > 0 ? items.join("\n") : "None found.");
  const ids = result.documentIds;
  const unverified = unverifiedFacts(result);

  const table =
    result.comparisonTable.length === 0
      ? "None found."
      : [
          row(["Field", ...ids.map(name)]),
          row(["---", ...ids.map(() => "---")]),
          ...result.comparisonTable.map((r) =>
            row([inline(r.field), ...ids.map((id) => inline(cellValue(r, id) ?? "—"))]),
          ),
        ].join("\n");

  return [
    "# Document analysis",
    `**Instruction:** ${inline(instruction)}`,
    "## Summary",
    result.summary,
    "## Comparison",
    table,
    "## Discrepancies",
    list(
      bySeverity(result.discrepancies).map(
        (d) =>
          `- **${inline(d.field)}** (${KIND_LABELS[d.kind]}, ${SEVERITY_LABELS[d.severity].toLowerCase()}): ${inline(d.description)} _Sources: ${d.sources.map(name).join(", ")}_`,
      ),
    ),
    "## Missing information",
    list(result.missingInformation.map((m) => `- **${inline(m.field)}**: not in ${name(m.docId)}`)),
    ...(unverified.length > 0
      ? [
          "## Unverified (not used in the comparison)",
          list(
            unverified.map((f) => `- **${inline(f.field)}**: ${inline(f.value)} (${name(f.docId)})`),
          ),
        ]
      : []),
    `_${formatMetrics(result)}_`,
  ].join("\n\n") + "\n";
}

/** Keeps a value on one line and stops it from breaking out of a table cell. */
function inline(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
}
