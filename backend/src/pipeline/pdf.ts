import fs from "node:fs/promises";
import { PDFParse } from "pdf-parse";
import { ParseError, type Parser } from "./types.js";

export const pdfParser: Parser = {
  async parse(filePath) {
    const bytes = await fs.readFile(filePath);
    if (!bytes.subarray(0, 1024).includes("%PDF-")) {
      throw new ParseError("File is not a valid PDF");
    }
    const pdf = new PDFParse({ data: new Uint8Array(bytes) });
    try {
      // The default joiner adds "-- 1 of 3 --" lines, which would make a scanned PDF look non-empty.
      const { text, total } = await pdf.getText({ pageJoiner: "" });
      if (text.trim() === "") {
        throw new ParseError("PDF has no extractable text (is it a scan?)");
      }
      return { text, pages: total };
    } catch (err) {
      if (err instanceof ParseError) throw err;
      throw new ParseError("Could not read PDF (corrupt or password-protected)", { cause: err });
    } finally {
      await pdf.destroy();
    }
  },
};
