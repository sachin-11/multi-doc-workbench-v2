import { CsvError, parse } from "csv-parse/sync";
import { readTextFile } from "./txt.js";
import { ParseError, type Parser } from "./types.js";

// Column names repeat on every row, so a small file with huge headers could exhaust memory.
const MAX_OUTPUT_CHARS = 20_000_000;

/** Turns each row into "column: value" lines, with a blank line between rows. */
export const csvParser: Parser = {
  async parse(filePath) {
    const [header, ...rows] = readRows(await readTextFile(filePath));
    if (!header) throw new ParseError("File is empty");
    if (rows.length === 0) throw new ParseError("CSV has a header but no data rows");

    const records: string[] = [];
    let length = 0;
    for (const row of rows) {
      const record = row
        .map((value, i) => `${header[i] || `column ${i + 1}`}: ${value}`)
        .join("\n");
      length += record.length;
      if (length > MAX_OUTPUT_CHARS) throw new ParseError("CSV is too large to convert to text");
      records.push(record);
    }
    return { text: records.join("\n\n") };
  },
};

function readRows(content: string): string[][] {
  try {
    return parse(content, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      relax_column_count: true, // keep rows with missing or extra cells
    });
  } catch (err) {
    if (!(err instanceof CsvError)) throw err;
    throw new ParseError(`Invalid CSV: ${err.message}`, { cause: err });
  }
}
