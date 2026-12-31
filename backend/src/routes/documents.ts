import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import type { DocumentRow, Store } from "../db.js";
import { HttpError } from "../errors.js";
import { detectType } from "../fileTypes.js";
import { parseDocument } from "../pipeline/index.js";
import { createUpload } from "../upload.js";

export function documentsRouter(store: Store, uploadDir: string): Router {
  const router = Router();

  router.post("/", createUpload(uploadDir), async (req, res) => {
    const files = (req.files ?? []) as Express.Multer.File[];
    if (files.length === 0) {
      throw new HttpError(400, "no_files", 'Attach at least one file in the "files" field');
    }
    try {
      const rows = await Promise.all(files.map(toRow));
      store.insertDocuments(rows);
      res.status(201).json({
        ids: rows.map((row) => row.id),
        documents: rows.map(({ text: _text, ...summary }) => summary),
      });
    } catch (err) {
      // Nothing was recorded, so don't leave orphaned files behind.
      await Promise.all(files.map((file) => fs.rm(file.path, { force: true })));
      throw err;
    }
  });

  router.get("/", (_req, res) => {
    res.json({ documents: store.listDocuments() });
  });

  router.get("/:id", (req, res) => {
    const document = store.getDocument(req.params.id);
    if (!document) throw new HttpError(404, "document_not_found", "Document does not exist");
    res.json({ document });
  });

  return router;
}

/** A file that can't be parsed is still recorded, with status "failed". */
async function toRow(file: Express.Multer.File): Promise<DocumentRow> {
  const type = detectType(file.originalname, file.mimetype);
  if (!type) throw new Error("File passed the upload filter with an unknown type");
  return {
    id: path.parse(file.filename).name,
    original_name: file.originalname,
    type,
    created_at: new Date().toISOString(),
    ...(await parseDocument(file.path, type)),
  };
}
