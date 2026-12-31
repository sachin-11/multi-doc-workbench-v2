import type { DocumentType } from "../fileTypes.js";
import { csvParser } from "./csv.js";
import { pdfParser } from "./pdf.js";
import { txtParser } from "./txt.js";
import { ParseError, type Parser } from "./types.js";

const parsers: Record<DocumentType, Parser> = {
  pdf: pdfParser,
  txt: txtParser,
  csv: csvParser,
};

export type ParseOutcome =
  | { status: "ready"; text: string; error: null }
  | { status: "failed"; text: null; error: string };

/** Never throws: a file that can't be parsed gives a "failed" outcome with a readable error. */
export async function parseDocument(filePath: string, type: DocumentType): Promise<ParseOutcome> {
  try {
    const text = (await parsers[type].parse(filePath)).text.trim();
    if (text === "") throw new ParseError("File is empty");
    return { status: "ready", text, error: null };
  } catch (err) {
    if (err instanceof ParseError) return { status: "failed", text: null, error: err.message };
    console.error(`Unexpected ${type} parser error:`, err);
    return { status: "failed", text: null, error: "Could not read this file" };
  }
}
