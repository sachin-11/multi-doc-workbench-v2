import fs from "node:fs/promises";
import { extractText as extractPdfText } from "unpdf";
import type { DocumentType } from "./fileTypes.js";

/** Thrown with a message that is safe to show to the user. */
export class ExtractionError extends Error {}

export async function extractText(filePath: string, type: DocumentType): Promise<string> {
  const bytes = await fs.readFile(filePath);
  const text = (type === "pdf" ? await readPdf(bytes) : decodeText(bytes)).trim();
  if (text === "") {
    throw new ExtractionError(
      type === "pdf" ? "No extractable text (is this a scanned PDF?)" : "File is empty",
    );
  }
  return text;
}

async function readPdf(bytes: Buffer): Promise<string> {
  if (!bytes.subarray(0, 1024).includes("%PDF-")) {
    throw new ExtractionError("File is not a valid PDF");
  }
  try {
    const { text } = await extractPdfText(new Uint8Array(bytes), { mergePages: true });
    return text;
  } catch (err) {
    console.warn("PDF extraction failed:", err);
    throw new ExtractionError("Could not read PDF (corrupt or password-protected)");
  }
}

function decodeText(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes.includes(0)) throw new ExtractionError("File contains binary data, not text");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel often saves CSV files in the Windows code page.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
