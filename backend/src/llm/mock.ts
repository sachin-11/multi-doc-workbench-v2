import type { LlmProvider } from "./index.js";

/** Deterministic and offline, for development and tests. */
export const mockProvider: LlmProvider = {
  name: "mock",
  analyze: async ({ instruction, documents }) => ({
    answer: `[mock] "${instruction}" over ${documents.length} document(s): ${documents
      .map((doc) => doc.name)
      .join(", ")}`,
    documents: documents.map((doc) => ({
      documentId: doc.id,
      keyPoints: [
        `${doc.chunks.length} chunk(s)`,
        `Starts with: ${doc.chunks[0]?.text.slice(0, 80) ?? ""}`,
      ],
    })),
  }),
};
