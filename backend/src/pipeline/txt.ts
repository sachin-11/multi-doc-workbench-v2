import fs from "node:fs/promises";
import { ParseError, type Parser } from "./types.js";

export const txtParser: Parser = {
  parse: async (filePath) => ({ text: await readTextFile(filePath) }),
};

export async function readTextFile(filePath: string): Promise<string> {
  const bytes = await fs.readFile(filePath);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes.includes(0)) throw new ParseError("File contains binary data, not text");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Excel often saves CSV files in the Windows code page.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
