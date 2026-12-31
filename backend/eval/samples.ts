import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { BACKEND_ROOT } from "../src/config.js";
import type { DocumentType } from "../src/fileTypes.js";
import { chunkText } from "../src/pipeline/chunk.js";
import { parseDocument } from "../src/pipeline/index.js";

const SAMPLES_DIR = path.join(BACKEND_ROOT, "../samples");

const expectedSchema = z.object({
  instruction: z.string(),
  documents: z.array(z.string()),
  discrepancies: z.array(z.object({ field: z.string(), files: z.array(z.string()) })),
});
export type Expected = z.infer<typeof expectedSchema>;

/** Loads expected.json and parses the documents it lists. File names double as document ids. */
export async function loadSamples() {
  const json = await fs.readFile(path.join(SAMPLES_DIR, "expected.json"), "utf8");
  const expected = expectedSchema.parse(JSON.parse(json));
  const documents = await Promise.all(
    expected.documents.map(async (name) => {
      const type = path.extname(name).slice(1) as DocumentType;
      const { text, error } = await parseDocument(path.join(SAMPLES_DIR, name), type);
      if (text === null) throw new Error(`${name}: ${error}`);
      return { id: name, name, chunks: chunkText(name, text) };
    }),
  );
  return { expected, documents };
}
