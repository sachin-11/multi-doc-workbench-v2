export interface ParsedFile {
  text: string;
  /** Page count, for formats that have pages. */
  pages?: number;
}

export interface Parser {
  parse(filePath: string): Promise<ParsedFile>;
}

/** Thrown with a message that is safe to show to the user. */
export class ParseError extends Error {}
