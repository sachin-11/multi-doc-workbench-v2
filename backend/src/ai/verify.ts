import type { Fact } from "./schemas.js";

export interface CheckedFact extends Fact {
  /** True when the quote is in the document and the value is in the quote. */
  verified: boolean;
  /** Where the quote is in the document's text, or null when it isn't there. */
  position: { start: number; end: number } | null;
}

export function verifyFact(fact: Fact, documentText: string): CheckedFact {
  const position = findText(documentText, fact.quote);
  // Without the second check, a real quote could carry a "corrected" or made-up value.
  const verified = position !== null && findText(fact.quote, fact.value) !== null;
  return { ...fact, verified, position };
}

// Scripts that separate words with spaces, plus digits.
const WORD = "[\\p{Script=Latin}\\p{Script=Devanagari}\\p{N}]";
const STARTS_WITH_WORD = new RegExp(`^${WORD}`, "u");
const ENDS_WITH_WORD = new RegExp(`${WORD}$`, "u");

/**
 * Finds needle in text, ignoring case, whitespace differences and typographic quotes or dashes.
 * Matches whole words and numbers only: "Rahul Mehta" is not in "Rahul Mehtaa", nor "50" in "50,000".
 */
export function findText(text: string, needle: string): { start: number; end: number } | null {
  const trimmed = needle.trim();
  if (trimmed === "") return null;
  const before = STARTS_WITH_WORD.test(trimmed) ? `(?<!${WORD}|\\d[.,])` : "";
  const after = ENDS_WITH_WORD.test(trimmed) ? `(?!${WORD}|[.,]\\d)` : "";
  const body = trimmed.split(/\s+/).map(toPattern).join("\\s+");
  const match = new RegExp(before + body + after, "iu").exec(text);
  return match ? { start: match.index, end: match.index + match[0].length } : null;
}

function toPattern(word: string): string {
  return word
    .replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")
    .replace(/['\u2018\u2019]/g, "['\u2018\u2019]")
    .replace(/["\u201c\u201d]/g, '["\u201c\u201d]')
    .replace(/[-\u2010-\u2014]/g, "[-\u2010-\u2014]");
}
