// These types mirror the backend's JSON responses.
export interface DocumentSummary {
  id: string;
  original_name: string;
  type: "pdf" | "txt" | "csv";
  status: "ready" | "failed";
  error: string | null;
  created_at: string;
}

/** A stated value and where its quote is in the document's text (null when not found). */
export interface Evidence {
  docId: string;
  value: string;
  quote: string;
  position: { start: number; end: number } | null;
}

export interface Discrepancy {
  field: string;
  description: string;
  sources: string[];
  kind: "fact" | "interpretation";
  severity: "high" | "medium" | "low";
  evidence: Evidence[];
}

export interface AnalysisResult {
  documentIds: string[];
  provider: string;
  summary: string;
  comparisonTable: { field: string; values: { docId: string; value: string }[] }[];
  discrepancies: Discrepancy[];
  missingInformation: { field: string; docId: string }[];
  extractions: {
    docId: string;
    facts: (Omit<Evidence, "docId"> & { field: string; verified: boolean })[];
  }[];
  metrics: { inputTokens: number; outputTokens: number; costUsd: number; durationMs: number };
}

export interface Analysis {
  id: string;
  instruction: string;
  result: AnalysisResult;
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  return (await request<{ documents: DocumentSummary[] }>("/api/documents")).documents;
}

export async function getDocumentText(id: string): Promise<string> {
  const { document } = await request<{ document: { text: string | null } }>(`/api/documents/${id}`);
  return document.text ?? "";
}

export async function uploadDocuments(files: File[]): Promise<DocumentSummary[]> {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const init = { method: "POST", body: form };
  return (await request<{ documents: DocumentSummary[] }>("/api/documents", init)).documents;
}

export async function deleteDocument(id: string): Promise<void> {
  await request(`/api/documents/${id}`, { method: "DELETE" });
}

export type Progress =
  | { step: "extract"; done: number; total: number }
  | { step: "verify" | "compare" | "review" };

type StreamEvent =
  | ({ type: "progress" } & Progress)
  | { type: "result"; analysis: Analysis }
  | { type: "error"; error: { code: string; message: string } };

/** Runs an analysis, reporting each step as the backend starts it. */
export async function analyze(
  documentIds: string[],
  instruction: string,
  onProgress: (progress: Progress) => void,
): Promise<Analysis> {
  const res = await send("/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson" },
    body: JSON.stringify({ documentIds, instruction }),
  });
  if (!res.ok || !res.body) throw await toError(res);

  const lost = new ApiError("connection_lost", "The connection to the backend was lost.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read().catch(() => {
      throw lost;
    });
    if (done) throw lost; // the stream always ends with a result or an error
    const lines = (buffer + value).split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      const event = JSON.parse(line) as StreamEvent;
      if (event.type === "result") return event.analysis;
      if (event.type === "error") throw new ApiError(event.error.code, event.error.message);
      onProgress(event);
    }
  }
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await send(url, init);
  if (!res.ok) throw await toError(res);
  return (await res.json()) as T;
}

const unreachable = () =>
  new ApiError("unreachable", "Cannot reach the backend. Check that it is running.");

function send(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, init).catch(() => {
    throw unreachable();
  });
}

async function toError(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => null);
  if (body?.error) return new ApiError(body.error.code, body.error.message);
  // The dev proxy answers with a bodyless 5xx when the backend is down.
  return res.status >= 500 ? unreachable() : new ApiError("http_error", `HTTP ${res.status}`);
}
