import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { analyzeDocuments, type Progress } from "../ai/analyzeDocuments.js";
import type { LlmClient } from "../ai/llmClient.js";
import type { Store } from "../db.js";
import { describeError, HttpError } from "../errors.js";
import { chunkText } from "../pipeline/chunk.js";

// Bounds the cost of one request (roughly 200k tokens). Longer input is rejected, never truncated.
const MAX_TOTAL_CHARS = 600_000;

/** Clients that accept this get live progress. Others get one JSON response. */
const NDJSON = "application/x-ndjson";

const analyzeBody = z.strictObject({
  documentIds: z
    .array(z.uuid())
    .min(1)
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, "must not contain duplicates"),
  instruction: z.string().trim().min(1).max(4000),
});

export function analyzeRouter(store: Store, llm: LlmClient): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    const { documentIds, instruction } = analyzeBody.parse(req.body);

    const rows = documentIds.map((id) => ({ id, row: store.getDocument(id) }));
    const missing = rows.filter(({ row }) => !row).map(({ id }) => id);
    if (missing.length > 0) {
      throw new HttpError(404, "documents_not_found", "Some documents do not exist", missing);
    }
    const documents = rows.flatMap(({ row }) =>
      row?.text != null ? [{ id: row.id, name: row.original_name, text: row.text }] : [],
    );
    if (documents.length < rows.length) {
      const unreadable = rows.filter(({ row }) => row?.text == null).map(({ id }) => id);
      throw new HttpError(422, "documents_not_ready", "Some documents have no text", unreadable);
    }
    const totalChars = documents.reduce((sum, doc) => sum + doc.text.length, 0);
    if (totalChars > MAX_TOTAL_CHARS) {
      throw new HttpError(
        413,
        "documents_too_long",
        `Selected documents total ${totalChars} characters; the limit is ${MAX_TOTAL_CHARS}`,
      );
    }

    const run = async (onProgress?: (progress: Progress) => void) => {
      const output = await analyzeDocuments(
        llm,
        instruction,
        documents.map(({ id, name, text }) => ({ id, name, chunks: chunkText(id, text) })),
        onProgress,
      );
      const result = { documentIds, provider: llm.name, ...output };
      const id = randomUUID();
      const created_at = new Date().toISOString();
      store.insertAnalysis({ id, instruction, result_json: JSON.stringify(result), created_at });
      return { id, instruction, result, created_at };
    };

    if (req.headers.accept !== NDJSON) {
      res.status(201).json(await run());
      return;
    }
    // One JSON object per line: progress events, then either the analysis or an error.
    const send = (event: object) => void res.write(`${JSON.stringify(event)}\n`);
    res.status(200).type(NDJSON);
    try {
      const analysis = await run((progress) => send({ type: "progress", ...progress }));
      send({ type: "result", analysis });
    } catch (err) {
      send({ type: "error", ...describeError(err).body }); // the 200 status is already sent
    }
    res.end();
  });

  return router;
}
