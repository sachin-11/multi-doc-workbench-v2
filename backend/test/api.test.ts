import fs from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import type { Store } from "../src/db.js";
import { HttpError } from "../src/errors.js";
import { makePdf } from "./makePdf.js";
import { startTestServer } from "./testServer.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

let server: Awaited<ReturnType<typeof startTestServer>>;
let uploadDir: string;
let store: Store;
let base: string;

beforeEach(async () => {
  server = await startTestServer();
  ({ uploadDir, store, base } = server);
});

afterEach(() => server.stop());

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

  const one = await call(`/api/documents/${ids[1]}`);
  expect(one.body.document).toMatchObject({ id: ids[1], text: "namaste" });
  expect((await call("/api/documents/unknown")).status).toBe(404);

  const analyzed = await analyze({ documentIds: ids, instruction: "summarize" });
  expect(analyzed.status).toBe(201);
  expect(analyzed.body.result.documentIds).toEqual(ids);
  expect(analyzed.body.result.extractions.map((e: any) => e.docId)).toEqual(ids);
  expect(analyzed.body.result.summary).toContain("summarize");
  expect(JSON.parse(store.getAnalysis(analyzed.body.id)!.result_json)).toEqual(
    analyzed.body.result,
  );
});

test("deletes a document and its file, and nothing else", async () => {
  const { ids } = (await upload(["a.txt", "text/plain", "one"], ["a.txt", "text/plain", "two"])).body;
  const analyzed = await analyze({ documentIds: ids, instruction: "summarize" });

  const deleted = await call(`/api/documents/${ids[0]}`, { method: "DELETE" });
  expect(deleted).toEqual({ status: 200, body: { id: ids[0] } });
  expect(fs.readdirSync(uploadDir)).toEqual([`${ids[1]}.txt`]);
  expect(store.listDocuments().map((doc) => doc.id)).toEqual([ids[1]]);
  expect(store.getAnalysis(analyzed.body.id)).toBeDefined();

  const again = await call(`/api/documents/${ids[0]}`, { method: "DELETE" });
  expect(again.status).toBe(404);
  expect((await analyze({ documentIds: ids, instruction: "x" })).status).toBe(404);
});

test("deletes a document whose file is already gone", async () => {
  const { ids } = (await upload(["a.txt", "text/plain", "one"])).body;
  fs.rmSync(`${uploadDir}/${ids[0]}.txt`);
  expect((await call(`/api/documents/${ids[0]}`, { method: "DELETE" })).status).toBe(200);
  expect(store.listDocuments()).toEqual([]);
});

test.each<[string, Upload]>([
  [".exe file", ["setup.exe", "application/x-msdownload", "MZ"]],
  [".exe file posing as text", ["setup.exe", "text/plain", "MZ"]],
  ["mime type", ["page.txt", "text/html", "x"]],
  ["mismatched pair", ["a.pdf", "text/plain", "x"]],
])("upload rejects: %s, and stores nothing", async (_label, bad) => {
  const res = await upload(["ok.txt", "text/plain", "fine"], bad);
  expect(res.status).toBe(415);
  expect(res.body.error.code).toBe("unsupported_file_type");
  expect(fs.readdirSync(uploadDir)).toEqual([]);
  expect(store.listDocuments()).toEqual([]);
});

test("upload rejects a file over 5 MB but accepts exactly 5 MB", async () => {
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

test("records unreadable files as failed and refuses to analyze them", async () => {
  const res = await upload(
    ["fake.pdf", "application/pdf", "not a pdf"],
    ["corrupt.pdf", "application/pdf", "%PDF-1.4 garbage"],
    ["binary.txt", "text/plain", new Uint8Array([1, 0, 2])],
    ["empty.csv", "text/csv", ""],
  );
  expect(res.status).toBe(201);
  for (const doc of res.body.documents) {
    expect(doc.status).toBe("failed");
    expect(doc.error).toBeTruthy();
  }
  const analyzed = await analyze({ documentIds: res.body.ids, instruction: "x" });
  expect(analyzed.status).toBe(422);
  expect(analyzed.body.error.details).toEqual(res.body.ids);
});

async function streamAnalysis(documentIds: string[]) {
  const res = await fetch(`${base}/api/analyze`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson" },
    body: JSON.stringify({ documentIds, instruction: "x" }),
  });
  const events = (await res.text()).trim().split("\n").map((line) => JSON.parse(line));
  return { status: res.status, events };
}

test("streams progress, then the saved analysis", async () => {
  const { body } = await upload(["a.txt", "text/plain", "total: 1"], ["b.txt", "text/plain", "total: 2"]);
  const { events } = await streamAnalysis(body.ids);
  expect(events.map((e) => (e.step === "extract" ? `extract ${e.done}/${e.total}` : (e.step ?? e.type)))).toEqual([
    "extract 0/2", "extract 1/2", "extract 2/2", "verify", "compare", "review", "result",
  ]);
  const { analysis } = events.at(-1);
  expect(analysis.result.discrepancies).toMatchObject([{ field: "total", kind: "fact", severity: "high" }]);
  expect(store.getAnalysis(analysis.id)).toBeDefined();
});

test("a stream reports errors, both before and after it has started", async () => {
  const early = await streamAnalysis([crypto.randomUUID()]);
  expect(early.status).toBe(404);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(server.llm, "reviewFacts").mockRejectedValue(new HttpError(503, "llm_rate_limited", "later"));
  const { body } = await upload(["a.txt", "text/plain", "total: 1"]);
  const { events } = await streamAnalysis(body.ids);
  expect(events.at(-1)).toMatchObject({ type: "error", error: { code: "llm_rate_limited" } });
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
