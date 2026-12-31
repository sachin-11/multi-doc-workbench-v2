import { z } from "zod";
import { HttpError } from "../errors.js";
import {
  compareFields,
  toEvidence,
  type CheckedDocument,
  type ComparisonRow,
  type Mismatch,
} from "./compareFields.js";
import type { ExtractInput, LlmClient, LlmReply, Usage } from "./llmClient.js";
import { isDescriptiveField } from "./normalize.js";
import { extractionSchema, reviewSchema } from "./schemas.js";
import { severityOf, type Severity } from "./severity.js";
import { verifyFact } from "./verify.js";

export interface AnalysisResult {
  summary: string;
  comparisonTable: ComparisonRow[];
  /** kind "fact" comes from the comparator in code, "interpretation" from the LLM. */
  discrepancies: (Mismatch & { kind: "fact" | "interpretation"; severity: Severity })[];
  missingInformation: { field: string; docId: string; kind: "interpretation" }[];
  /** Every extracted fact, including the unverified ones that were left out of the comparison. */
  extractions: CheckedDocument[];
  metrics: Usage & { durationMs: number };
}

/** Sent when a step starts, and in "extract" again each time a document is done. */
export type Progress =
  | { step: "extract"; done: number; total: number }
  | { step: "verify" | "compare" | "review" };

/**
 * Pass 1 extracts facts from each document on its own. Code then verifies the quotes and compares
 * the values. Pass 2 sees only verified facts, and can add interpretation but not change findings.
 */
export async function analyzeDocuments(
  llm: LlmClient,
  instruction: string,
  documents: ExtractInput["document"][],
  onProgress: (progress: Progress) => void = () => {},
): Promise<AnalysisResult> {
  const startedAt = performance.now();
  const usage: Usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };

  let done = 0;
  const reportExtract = () => onProgress({ step: "extract", done, total: documents.length });
  reportExtract();
  const extracted = await Promise.all(
    documents.map(async (document) => {
      const { facts } = await withRetry(
        `extracting facts from "${document.name}"`,
        extractionSchema(z.literal(document.id)),
        usage,
        (previousError) => llm.extractFacts({ instruction, document }, previousError),
      );
      done += 1;
      reportExtract();
      return { document, facts };
    }),
  );

  onProgress({ step: "verify" });
  const extractions = extracted.map(({ document, facts }): CheckedDocument => {
    const text = document.chunks.map((chunk) => chunk.text).join("");
    const checked = facts.map((fact) => verifyFact(fact, text));
    return { docId: document.id, name: document.name, facts: checked };
  });

  onProgress({ step: "compare" });
  const { table, mismatches } = compareFields(extractions);

  // Pass 2 doesn't get descriptive fields, so it can't report a document's type as a difference.
  const reviewable = extractions.flatMap(({ docId, facts }, d) =>
    facts
      .filter((fact) => fact.verified && !isDescriptiveField(fact.field))
      .map((fact, f) => ({ id: `d${d + 1}f${f + 1}`, docId, fact })),
  );
  onProgress({ step: "review" });
  const review = await withRetry(
    "reviewing the facts",
    reviewSchema(
      z.enum(documents.map(({ id }) => id)),
      z.enum(reviewable.map(({ id }) => id)),
    ),
    usage,
    (previousError) =>
      llm.reviewFacts(
        {
          instruction,
          documents: extractions.map(({ docId, name }) => ({
            docId,
            name,
            facts: reviewable
              .filter((v) => v.docId === docId)
              .map(({ id, fact: { field, value, quote } }) => ({ id, field, value, quote })),
          })),
          mismatches: mismatches.map(({ field, description }) => ({ field, description })),
        },
        previousError,
      ),
  );

  return {
    summary: review.summary,
    comparisonTable: table,
    discrepancies: [
      ...mismatches.map((mismatch) => ({
        ...mismatch,
        kind: "fact" as const,
        severity: severityOf("fact", mismatch.field, mismatch.evidence.map((item) => item.value)),
      })),
      ...review.interpretations.map(({ field, description, sources, factIds }) => ({
        field,
        description,
        sources,
        evidence: reviewable
          .filter(({ id }) => factIds.includes(id))
          .map(({ docId, fact }) => toEvidence(docId, fact)),
        kind: "interpretation" as const,
        severity: severityOf("interpretation", field, []),
      })),
    ],
    missingInformation: review.missingInformation.map((item) => ({
      ...item,
      kind: "interpretation" as const,
    })),
    extractions,
    metrics: { ...usage, durationMs: Math.round(performance.now() - startedAt) },
  };
}

/** Validates the reply; on failure retries once with the error message, then gives up. */
async function withRetry<T>(
  step: string,
  schema: z.ZodType<T>,
  usage: Usage,
  call: (previousError?: string) => Promise<LlmReply>,
): Promise<T> {
  const attempt = async (previousError?: string) => {
    const reply = await call(previousError);
    usage.inputTokens += reply.usage.inputTokens;
    usage.outputTokens += reply.usage.outputTokens;
    usage.costUsd += reply.usage.costUsd;
    return validate(schema, reply);
  };
  const first = await attempt();
  if (first.ok) return first.data;
  console.warn(`Invalid LLM output while ${step}, retrying: ${first.error}`);
  const second = await attempt(first.error);
  if (second.ok) return second.data;
  throw new HttpError(
    502,
    "llm_invalid_output",
    `The AI returned invalid output twice while ${step}. Please try again.`,
    second.error,
  );
}

type Validated<T> = { ok: true; data: T } | { ok: false; error: string };

function validate<T>(schema: z.ZodType<T>, reply: LlmReply): Validated<T> {
  if (reply.problem) return { ok: false, error: reply.problem };
  let json: unknown;
  try {
    json = JSON.parse(reply.text);
  } catch {
    // The parser's message quotes the reply, which can contain document text, and this gets logged.
    return { ok: false, error: "Not valid JSON" };
  }
  const parsed = schema.safeParse(json);
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, error: z.prettifyError(parsed.error) };
}
