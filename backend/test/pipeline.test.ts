import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { DocumentType } from "../src/fileTypes.js";
import { chunkText, MAX_CHUNK_CHARS } from "../src/pipeline/chunk.js";
import { parseDocument } from "../src/pipeline/index.js";
import { pdfParser } from "../src/pipeline/pdf.js";
import { makePdf } from "./makePdf.js";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pipeline-"));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function write(content: string | Uint8Array): string {
  const file = path.join(dir, crypto.randomUUID());
  fs.writeFileSync(file, content);
  return file;
}

const parse = (type: DocumentType, content: string | Uint8Array) =>
  parseDocument(write(content), type);

test("pdf: returns text and page count", async () => {
  expect(await pdfParser.parse(write(makePdf("Hello PDF")))).toEqual({
    text: expect.stringContaining("Hello PDF"),
    pages: 1,
  });
});

test("txt: decodes UTF-8, UTF-16 and Windows-1252", async () => {
  expect((await parse("txt", "नमस्ते")).text).toBe("नमस्ते");
  expect((await parse("txt", Buffer.from("\ufeffhello", "utf16le"))).text).toBe("hello");
  expect((await parse("txt", Buffer.from("caf\u00e9", "latin1"))).text).toBe("café");
});

test("csv: writes column: value lines", async () => {
  const csv = '\ufeffname,note,\r\nAsha,"hi, there",x\r\n\r\nRavi\r\n';
  expect((await parse("csv", csv)).text).toBe(
    "name: Asha\nnote: hi, there\ncolumn 3: x\n\nname: Ravi",
  );
});

test.each<[string, DocumentType, string | Uint8Array, RegExp]>([
  ["empty txt", "txt", "  \n", /empty/],
  ["binary txt", "txt", new Uint8Array([1, 0, 2]), /binary/],
  ["empty csv", "csv", "", /empty/],
  ["header-only csv", "csv", "a,b\n", /no data rows/],
  ["malformed csv", "csv", 'a,b\n"unclosed,1', /Invalid CSV/],
  ["csv that expands hugely", "csv", `${"h".repeat(100_000)}\n${"1\n".repeat(300)}`, /too large/],
  ["not a pdf", "pdf", "plain text", /not a valid PDF/],
  ["corrupt pdf", "pdf", "%PDF-1.4 garbage", /Could not read PDF/],
  ["pdf without text", "pdf", makePdf(""), /no extractable text/],
])("fails cleanly: %s", async (_label, type, content, error) => {
  expect(await parse(type, content)).toEqual({
    status: "failed",
    text: null,
    error: expect.stringMatching(error),
  });
});

test("an unexpected error also becomes a failed document", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const outcome = await parseDocument(path.join(dir, "missing"), "txt");
  expect(outcome).toEqual({ status: "failed", text: null, error: "Could not read this file" });
  log.mockRestore();
});

test("chunks: up to the cap stays whole, longer text is split without loss", () => {
  expect(chunkText("d", "x".repeat(MAX_CHUNK_CHARS))).toHaveLength(1);
  for (const text of ["x".repeat(45_001), "some words\n".repeat(5000), `a${"😀".repeat(15_000)}`]) {
    const chunks = chunkText("doc-1", text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((c) => c.text).join("")).toBe(text);
    chunks.forEach((chunk, i) => {
      expect(chunk).toMatchObject({ documentId: "doc-1", index: i });
      expect(chunk.text.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
      expect(chunk.text.isWellFormed()).toBe(true);
    });
  }
});

test("chunks: prefers to break at a newline", () => {
  expect(chunkText("d", "aaaa aa\nbb bb", 10).map((c) => c.text)).toEqual(["aaaa aa\n", "bb bb"]);
});
