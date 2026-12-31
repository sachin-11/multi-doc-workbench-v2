import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { BACKEND_ROOT } from "./config.js";
import type { DocumentType } from "./fileTypes.js";

export interface DocumentRow {
  id: string;
  original_name: string;
  type: DocumentType;
  status: "ready" | "failed";
  error: string | null;
  text: string | null;
  created_at: string;
}

export type DocumentSummary = Omit<DocumentRow, "text">;

export interface AnalysisRow {
  id: string;
  instruction: string;
  result_json: string;
  created_at: string;
}

export type Store = ReturnType<typeof openStore>;

/** Opens the database (":memory:" works too) and applies schema.sql. */
export function openStore(filename: string) {
  const db = new Database(filename);
  db.pragma("journal_mode = WAL");
  db.exec(fs.readFileSync(path.join(BACKEND_ROOT, "schema.sql"), "utf8"));

  const insertDocument = db.prepare<[DocumentRow]>(
    `INSERT INTO documents (id, original_name, type, status, error, text, created_at)
     VALUES (@id, @original_name, @type, @status, @error, @text, @created_at)`,
  );
  const listDocuments = db.prepare<[], DocumentSummary>(
    `SELECT id, original_name, type, status, error, created_at
     FROM documents ORDER BY created_at DESC, rowid DESC`,
  );
  const getDocument = db.prepare<[string], DocumentRow>("SELECT * FROM documents WHERE id = ?");
  const deleteDocument = db.prepare<[string]>("DELETE FROM documents WHERE id = ?");
  const insertAnalysis = db.prepare<[AnalysisRow]>(
    `INSERT INTO analyses (id, instruction, result_json, created_at)
     VALUES (@id, @instruction, @result_json, @created_at)`,
  );
  const getAnalysis = db.prepare<[string], AnalysisRow>("SELECT * FROM analyses WHERE id = ?");

  return {
    /** Inserts all rows or none. */
    insertDocuments: db.transaction((rows: DocumentRow[]) => {
      for (const row of rows) insertDocument.run(row);
    }),
    listDocuments: () => listDocuments.all(),
    getDocument: (id: string) => getDocument.get(id),
    deleteDocument: (id: string) => void deleteDocument.run(id),
    insertAnalysis: (row: AnalysisRow) => void insertAnalysis.run(row),
    getAnalysis: (id: string) => getAnalysis.get(id),
    close: () => void db.close(),
  };
}
