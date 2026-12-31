import { z } from "zod";
import { HttpError } from "../errors.js";
import { InvalidOutputError, type ExtractInput, type LlmClient } from "./llmClient.js";
import { comparisonSchema, extractionSchema, type Comparison, type Extraction } from "./schemas.js";

export interface AnalysisResult extends Comparison {
  /** Pass 1 output: the facts, with quotes, that the comparison is based on. */
  extractions: Extraction[];
}

/** Pass 1 extracts facts from each document on its own; pass 2 compares only those facts. */
export async function analyzeDocuments(
  llm: LlmClient,
  instruction: string,
  documents: ExtractInput["document"][],
): Promise<AnalysisResult> {
  const extractions = await Promise.all(
    documents.map((document) =>
      withRetry(
        `extracting facts from "${document.name}"`,
        extractionSchema(z.literal(document.id)),
        (previousError) => llm.extractFacts({ instruction, document }, previousError),
      ),
    ),
  );

  const comparison = await withRetry(
    "comparing the documents",
    comparisonSchema(z.enum(documents.map(({ id }) => id))),
    (previousError) =>
      llm.compareFacts(
        {
          instruction,
          documents: documents.map(({ name }, i) => ({ name, ...extractions[i]! })),
        },
        previousError,
      ),
  );
  return { ...comparison, extractions };
}

/** Validates the reply; on failure retries once with the error message, then gives up. */
async function withRetry<T>(
  step: string,
  schema: z.ZodType<T>,
  call: (previousError?: string) => Promise<string>,
): Promise<T> {
  const first = await attempt(schema, call);
  if (first.ok) return first.data;
  console.warn(`Invalid LLM output while ${step}, retrying: ${first.error}`);
  const second = await attempt(schema, () => call(first.error));
  if (second.ok) return second.data;
  throw new HttpError(
    502,
    "llm_invalid_output",
    `The AI returned invalid output twice while ${step}. Please try again.`,
    second.error,
  );
}

type Attempt<T> = { ok: true; data: T } | { ok: false; error: string };

async function attempt<T>(schema: z.ZodType<T>, call: () => Promise<string>): Promise<Attempt<T>> {
  try {
    const parsed = schema.safeParse(JSON.parse(await call()));
    return parsed.success
      ? { ok: true, data: parsed.data }
      : { ok: false, error: z.prettifyError(parsed.error) };
  } catch (err) {
    // V8's message quotes the reply, which can contain document text, and this error gets logged.
    if (err instanceof SyntaxError) return { ok: false, error: "Not valid JSON" };
    if (err instanceof InvalidOutputError) return { ok: false, error: err.message };
    throw err; // network, auth, rate limit, refusal: a corrective retry would not help
  }
}
