import type { CompareInput, ExtractInput, LlmClient } from "./llmClient.js";
import type { Comparison, Extraction } from "./schemas.js";

const MAX_FACTS = 50;

/** Deterministic and offline: treats "field: value" lines as facts and compares them literally. */
export class MockClient implements LlmClient {
  readonly name = "mock";

  async extractFacts({ document }: ExtractInput): Promise<string> {
    const lines = document.chunks
      .map((chunk) => chunk.text)
      .join("")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
    const facts = lines.flatMap((quote) => {
      const [, field, value] = /^([^:]{1,60}):\s*(\S.*)$/.exec(quote) ?? [];
      return field && value ? [{ field: field.trim(), value, quote }] : [];
    });
    if (facts.length === 0 && lines[0]) {
      facts.push({ field: "opening line", value: lines[0], quote: lines[0] });
    }
    return JSON.stringify({
      docId: document.id,
      facts: facts.slice(0, MAX_FACTS),
    } satisfies Extraction);
  }

  async compareFacts({ instruction, documents }: CompareInput): Promise<string> {
    const fields = new Map<string, Map<string, Set<string>>>(); // field -> docId -> values
    for (const { docId, facts } of documents) {
      for (const { field, value } of facts) {
        const key = field.toLowerCase();
        const byDoc = fields.get(key) ?? new Map<string, Set<string>>();
        fields.set(key, byDoc);
        byDoc.set(docId, (byDoc.get(docId) ?? new Set()).add(value));
      }
    }

    const comparisonTable = [...fields].map(([field, byDoc]) => ({
      field,
      values: [...byDoc].map(([docId, values]) => ({ docId, value: [...values].join(", ") })),
    }));
    return JSON.stringify({
      summary: `[mock] "${instruction}": compared ${fields.size} field(s) across ${documents
        .map((doc) => doc.name)
        .join(", ")}.`,
      comparisonTable,
      discrepancies: comparisonTable
        .filter(({ values }) => new Set(values.map((v) => v.value)).size > 1)
        .map(({ field, values }) => ({
          field,
          description: `Documents give different values: ${values.map((v) => v.value).join(" / ")}`,
          sources: values.map((v) => v.docId),
          kind: "fact" as const,
        })),
      missingInformation: [...fields].flatMap(([field, byDoc]) =>
        documents.filter(({ docId }) => !byDoc.has(docId)).map(({ docId }) => ({ field, docId })),
      ),
    } satisfies Comparison);
  }
}
