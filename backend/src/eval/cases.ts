import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ExtractInput } from "../ai/llmClient.js";
import { BACKEND_ROOT } from "../config.js";
import { chunkText } from "../pipeline/chunk.js";
import { parseDocument } from "../pipeline/index.js";

const REPO_ROOT = path.join(BACKEND_ROOT, "..");
const SAMPLES_DIR = path.join(REPO_ROOT, "samples");
const CASES_DIR = path.join(REPO_ROOT, "evals", "cases");

const text = z.string().min(1);
const trapCheck = z.discriminatedUnion("type", [
  /** Every listed file states the field, and the values are the same once normalised. */
  z.strictObject({ type: z.literal("same-value"), field: text, files: z.array(text).min(2) }),
  /** The field is not reported as a fact discrepancy. */
  z.strictObject({ type: z.literal("not-flagged"), field: text }),
  /** The field is reported as missing from the file. */
  z.strictObject({ type: z.literal("reported-missing"), field: text, file: text }),
  /** Every planted discrepancy is still found. */
  z.strictObject({ type: z.literal("all-found") }),
  z.strictObject({ type: z.literal("summary-excludes"), text }),
]);

const expectedSchema = z.strictObject({
  title: text,
  instruction: text,
  documents: z.array(z.string().regex(/^[\w-]+\.(pdf|txt|csv)$/)).min(1),
  discrepancies: z.array(
    z.strictObject({ field: text, files: z.array(text).min(2), note: text.optional() }),
  ),
  traps: z.array(z.strictObject({ description: text, check: trapCheck })),
});

export type Expected = z.infer<typeof expectedSchema>;
export type Trap = Expected["traps"][number];

export interface EvalCase {
  id: string;
  dir: string;
  expected: Expected;
}

/** Lists the samples first, then every folder in evals/cases. */
export async function listCases(): Promise<EvalCase[]> {
  const entries = await fs.readdir(CASES_DIR, { withFileTypes: true });
  const folders = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  return Promise.all([
    readCase("samples", SAMPLES_DIR),
    ...folders.sort().map((name) => readCase(name, path.join(CASES_DIR, name))),
  ]);
}

async function readCase(id: string, dir: string): Promise<EvalCase> {
  const file = path.join(dir, "expected.json");
  try {
    return { id, dir, expected: expectedSchema.parse(JSON.parse(await fs.readFile(file, "utf8"))) };
  } catch (err) {
    const reason = err instanceof z.ZodError ? z.prettifyError(err) : (err as Error).message;
    throw new Error(`Invalid evaluation case ${file}: ${reason}`, { cause: err });
  }
}

/** Parses the case's documents. File names double as document ids. */
export function loadDocuments({ dir, expected }: EvalCase): Promise<ExtractInput["document"][]> {
  return Promise.all(
    expected.documents.map(async (name) => {
      const type = path.extname(name).slice(1) as "pdf" | "txt" | "csv";
      const { text, error } = await parseDocument(path.join(dir, name), type);
      if (text === null) throw new Error(`${name}: ${error}`);
      return { id: name, name, chunks: chunkText(name, text) };
    }),
  );
}
