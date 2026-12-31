import type { Chunk } from "../pipeline/chunk.js";
import type { Extraction } from "./schemas.js";

export interface ExtractInput {
  instruction: string;
  document: { id: string; name: string; chunks: Chunk[] };
}

/** Carries facts only. Document text must never reach the comparison pass. */
export interface CompareInput {
  instruction: string;
  documents: (Extraction & { name: string })[];
}

/**
 * Both methods return the model's raw JSON text; the caller validates it. When a reply was
 * rejected, the call is repeated with the validation error as `previousError`.
 */
export interface LlmClient {
  readonly name: string;
  extractFacts(input: ExtractInput, previousError?: string): Promise<string>;
  compareFacts(input: CompareInput, previousError?: string): Promise<string>;
}

/** The model replied, but not with usable output. Worth one retry, like a validation failure. */
export class InvalidOutputError extends Error {}
