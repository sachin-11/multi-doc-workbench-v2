import type { Analysis, DocumentSummary } from "./api";

export const KIND_LABELS = { fact: "Extracted fact", interpretation: "AI interpretation" } as const;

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
      result.discrepancies.map(
        (d) =>
          `- **${inline(d.field)}** (${KIND_LABELS[d.kind]}): ${inline(d.description)} _Sources: ${d.sources.map(name).join(", ")}_`,
      ),
    ),
    "## Missing information",
    list(result.missingInformation.map((m) => `- **${inline(m.field)}**: not in ${name(m.docId)}`)),
  ].join("\n\n") + "\n";
}

/** Keeps a value on one line and stops it from breaking out of a table cell. */
function inline(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
}
