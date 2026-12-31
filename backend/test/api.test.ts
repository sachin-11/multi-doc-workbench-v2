import fs from "node:fs";
import type { AddressInfo, Server } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { openStore, type Store } from "../src/db.js";
import { mockProvider } from "../src/llm/mock.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

let uploadDir: string;
let store: Store;
let server: Server;
let base: string;

beforeEach(async () => {
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "workbench-"));
  store = openStore(":memory:");
  const app = createApp({ store, uploadDir, llm: mockProvider });
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  store.close();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

type Upload = [name: string, mime: string, content: string | Uint8Array<ArrayBuffer>];

async function call(url: string, init?: RequestInit) {
  const res = await fetch(base + url, init);
  return { status: res.status, body: (await res.json()) as any };
}

function upload(...files: Upload[]) {
  const form = new FormData();
  for (const [name, type, content] of files) form.append("files", new Blob([content], { type }), name);
  return call("/api/documents", { method: "POST", body: form });
}

function analyze(body: unknown) {
  return call("/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function makePdf(text: string): string {
  const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  return `${pdf}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
}

test("uploads, lists and analyzes pdf, txt and csv", async () => {
  const uploaded = await upload(
    ["report.pdf", "application/pdf", makePdf("Hello PDF")],
    ["रिपोर्ट.txt", "text/plain", "namaste"],
    ["data.CSV", "application/vnd.ms-excel", "a,b\n1,2"],
  );
  expect(uploaded.status).toBe(201);
  const ids: string[] = uploaded.body.ids;
  expect(ids).toHaveLength(3);
  for (const id of ids) expect(id).toMatch(UUID);
  expect(store.getDocument(ids[0]!)?.text).toBe("Hello PDF");
  expect(fs.readdirSync(uploadDir).sort()).toEqual(
    [`${ids[0]}.pdf`, `${ids[1]}.txt`, `${ids[2]}.csv`].sort(),
  );

  const listed = await call("/api/documents");
  expect(listed.body.documents).toHaveLength(3);
  expect(listed.body.documents.map((d: any) => d.original_name)).toContain("रिपोर्ट.txt");
  expect(listed.body.documents[0]).not.toHaveProperty("text");

  const analyzed = await analyze({ documentIds: ids, instruction: "summarize" });
  expect(analyzed.status).toBe(201);
  expect(analyzed.body.result.documentIds).toEqual(ids);
  expect(analyzed.body.result.documents).toHaveLength(3);
});

test.each<[string, Upload]>([
  ["extension", ["evil.exe", "text/plain", "x"]],
  ["mime type", ["page.txt", "text/html", "x"]],
  ["mismatched pair", ["a.pdf", "text/plain", "x"]],
])("rejects a bad %s and stores nothing", async (_label, bad) => {
  const res = await upload(["ok.txt", "text/plain", "fine"], bad);
  expect(res.status).toBe(415);
  expect(res.body.error.code).toBe("unsupported_file_type");
  expect(fs.readdirSync(uploadDir)).toEqual([]);
  expect(store.listDocuments()).toEqual([]);
});

test("enforces the size limit at exactly 5 MB", async () => {
  const limit = 5 * 1024 * 1024;
  expect((await upload(["ok.txt", "text/plain", "x".repeat(limit)])).status).toBe(201);
  const res = await upload(["big.txt", "text/plain", "x".repeat(limit + 1)]);
  expect(res.status).toBe(413);
  expect(fs.readdirSync(uploadDir)).toHaveLength(1);
});

test("allows 5 files but not 6", async () => {
  const files = (n: number) =>
    Array.from({ length: n }, (_, i): Upload => [`${i}.txt`, "text/plain", "x"]);
  expect((await upload(...files(5))).status).toBe(201);
  const res = await upload(...files(6));
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe("limit_file_count");
  expect(fs.readdirSync(uploadDir)).toHaveLength(5);
});

test("rejects an upload without files", async () => {
  expect((await upload()).status).toBe(400);
});

test("records unreadable files as errors and refuses to analyze them", async () => {
  const res = await upload(
    ["fake.pdf", "application/pdf", "not a pdf"],
    ["corrupt.pdf", "application/pdf", "%PDF-1.4 garbage"],
    ["binary.txt", "text/plain", new Uint8Array([1, 0, 2])],
    ["empty.csv", "text/csv", ""],
  );
  expect(res.status).toBe(201);
  for (const doc of res.body.documents) {
    expect(doc.status).toBe("error");
    expect(doc.error).toBeTruthy();
  }
  const analyzed = await analyze({ documentIds: res.body.ids, instruction: "x" });
  expect(analyzed.status).toBe(422);
  expect(analyzed.body.error.details).toEqual(res.body.ids);
});

test("validates the analyze body", async () => {
  const id = crypto.randomUUID();
  const invalid = [
    {},
    { documentIds: [], instruction: "x" },
    { documentIds: ["nope"], instruction: "x" },
    { documentIds: [id, id], instruction: "x" },
    { documentIds: [id], instruction: "   " },
    { documentIds: [id], instruction: "x", extra: 1 },
    "{not json",
  ];
  for (const body of invalid) expect((await analyze(body)).status).toBe(400);
  const missing = await analyze({ documentIds: [id], instruction: "x" });
  expect(missing.status).toBe(404);
  expect(missing.body.error.details).toEqual([id]);
});

test("rejects documents that are too long to analyze", async () => {
  const { body } = await upload(["long.txt", "text/plain", "x".repeat(600_001)]);
  expect((await analyze({ documentIds: body.ids, instruction: "x" })).status).toBe(413);
});

test("unknown routes return a JSON 404", async () => {
  const res = await call("/nope");
  expect(res.status).toBe(404);
  expect(res.body.error.code).toBe("not_found");
});

test("requires an API key only for the anthropic provider", () => {
  expect(loadConfig({ ANTHROPIC_API_KEY: "" }).LLM_PROVIDER).toBe("mock");
  expect(() => loadConfig({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "" })).toThrow(
    /ANTHROPIC_API_KEY/,
  );
});
