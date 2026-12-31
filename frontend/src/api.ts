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

export interface AnalysisResult {
  documentIds: string[];
  provider: string;
  summary: string;
  comparisonTable: { field: string; values: { docId: string; value: string }[] }[];
  discrepancies: {
    field: string;
    description: string;
    sources: string[];
    kind: "fact" | "interpretation";
    evidence: Evidence[];
  }[];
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

export function analyze(documentIds: string[], instruction: string): Promise<Analysis> {
  return request("/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ documentIds, instruction }),
  });
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const unreachable = "Cannot reach the backend. Is it running?";
  const res = await fetch(url, init).catch(() => {
    throw new Error(unreachable);
  });
  const body = await res.json().catch(() => null);
  if (res.ok && body) return body as T;
  // The dev proxy answers with a bodyless 5xx when the backend is down.
  throw new Error(body?.error?.message ?? (res.status >= 500 ? unreachable : `HTTP ${res.status}`));
}
