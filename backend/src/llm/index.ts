import { z } from "zod";
import type { Config } from "../config.js";
import type { Chunk } from "../pipeline/chunk.js";
import { createAnthropicProvider } from "./anthropic.js";
import { mockProvider } from "./mock.js";

export const analysisSchema = z.object({
  answer: z.string().describe("Response to the instruction, drawing on all documents"),
  documents: z
    .array(z.object({ documentId: z.string(), keyPoints: z.array(z.string()) }))
    .describe("One entry per document, with the points relevant to the instruction"),
});

export type AnalysisOutput = z.infer<typeof analysisSchema>;

export interface AnalysisInput {
  instruction: string;
  documents: { id: string; name: string; chunks: Chunk[] }[];
}

export interface LlmProvider {
  name: string;
  analyze(input: AnalysisInput): Promise<AnalysisOutput>;
}

export function createLlmProvider(config: Config): LlmProvider {
  if (config.LLM_PROVIDER === "mock") return mockProvider;
  if (!config.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required");
  return createAnthropicProvider(config.ANTHROPIC_API_KEY, config.ANTHROPIC_WORKSPACE_ID);
}
