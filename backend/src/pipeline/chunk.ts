export const MAX_CHUNK_CHARS = 20_000;

export interface Chunk {
  documentId: string;
  /** Zero-based position within the document. */
  index: number;
  text: string;
}

/**
 * Splits text into pieces of at most maxChars, preferring to break after a newline, then a space.
 * Nothing is dropped: joining the chunks gives back the original text.
 */
export function chunkText(documentId: string, text: string, maxChars = MAX_CHUNK_CHARS): Chunk[] {
  const chunks: Chunk[] = [];
  let start = 0;
  while (start < text.length) {
    const end = findBreak(text, start, maxChars);
    chunks.push({ documentId, index: chunks.length, text: text.slice(start, end) });
    start = end;
  }
  return chunks;
}

function findBreak(text: string, start: number, maxChars: number): number {
  const limit = start + maxChars;
  if (limit >= text.length) return text.length;
  // Only look in the second half, so an early break can't produce tiny chunks.
  const window = text.slice(start + Math.floor(maxChars / 2), limit);
  for (const separator of ["\n", " "]) {
    const at = window.lastIndexOf(separator);
    if (at !== -1) return limit - window.length + at + 1;
  }
  // Don't cut an emoji or other surrogate pair in half.
  const last = text.charCodeAt(limit - 1);
  return last >= 0xd800 && last <= 0xdbff && maxChars > 1 ? limit - 1 : limit;
}
