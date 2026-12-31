import type { ExtractInput, LlmClient, LlmReply, ReviewInput } from "./llmClient.js";
import { canonicalField } from "./normalize.js";
import type { Extraction, Review } from "./schemas.js";

const MAX_FACTS = 50;

/** Deterministic and offline: treats "field: value" lines as facts. */
export class MockClient implements LlmClient {
  readonly name = "mock";

  async extractFacts({ document }: ExtractInput): Promise<LlmReply> {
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
    return reply({ docId: document.id, facts: facts.slice(0, MAX_FACTS) } satisfies Extraction);
  }

  async reviewFacts({ instruction, documents, mismatches }: ReviewInput): Promise<LlmReply> {
    const fieldsOf = (doc: ReviewInput["documents"][number]) =>
      new Set(doc.facts.map((fact) => canonicalField(fact.field)));
    const allFields = new Set(documents.flatMap((doc) => [...fieldsOf(doc)]));
    return reply({
      summary: `[mock] "${instruction}": ${mismatches.length} mismatch(es) in ${allFields.size} field(s) across ${documents
        .map((doc) => doc.name)
        .join(", ")}.`,
      interpretations: [],
      missingInformation: documents.flatMap((doc) => {
        const present = fieldsOf(doc);
        return [...allFields]
          .filter((field) => !present.has(field))
          .map((field) => ({ field, docId: doc.docId }));
      }),
    } satisfies Review);
  }
}

function reply(output: Extraction | Review): LlmReply {
  return {
    text: JSON.stringify(output),
    usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
  };
}
