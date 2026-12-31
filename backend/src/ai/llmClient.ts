import type { Chunk } from "../pipeline/chunk.js";
import type { Mismatch } from "./compareFields.js";
import type { Fact } from "./schemas.js";

export interface ExtractInput {
  instruction: string;
  document: { id: string; name: string; chunks: Chunk[] };
}

/** Carries verified facts only. Document text must never reach the second pass. */
export interface ReviewInput {
  instruction: string;
  documents: { docId: string; name: string; facts: (Fact & { id: string })[] }[];
  mismatches: Pick<Mismatch, "field" | "description">[];
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  /** Approximate, from list prices. */
  costUsd: number;
}

export interface LlmReply {
  /** The model's raw JSON text. The caller validates it. */
  text: string;
  usage: Usage;
  /** Set when the reply is unusable whatever its text says, for example cut off. */
  problem?: string;
}

/** When a reply was rejected, the call is repeated with the validation error as `previousError`. */
export interface LlmClient {
  readonly name: string;
  extractFacts(input: ExtractInput, previousError?: string): Promise<LlmReply>;
  reviewFacts(input: ReviewInput, previousError?: string): Promise<LlmReply>;
}
