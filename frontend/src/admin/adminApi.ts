import { request, type AnalysisResult } from "../api";

// These types mirror the backend's src/eval.
export type Provider = "mock" | "anthropic";

export interface Finding {
  field: string;
  files: string[];
}

export interface CaseResult {
  caseId: string;
  title: string;
  expected: (Finding & { note?: string })[];
  error?: string;
  score?: {
    found: Finding[];
    missed: Finding[];
    falsePositives: Finding[];
    precision: number | null;
    recall: number | null;
    f1: number | null;
    traps: { description: string; passed: boolean; detail: string }[];
  };
  actual?: Pick<AnalysisResult, "summary" | "discrepancies" | "missingInformation"> & {
    factCount: number;
    unverifiedCount: number;
  };
  metrics?: AnalysisResult["metrics"];
}

export interface EvalRun {
  id: string;
  provider: Provider;
  startedAt: string;
  status: "incomplete" | "completed";
  caseIds: string[];
  results: CaseResult[];
}

export interface Average {
  value: number | null;
  count: number;
}

export interface Overview {
  cases: { id: string; title: string; documents: number; discrepancies: number; traps: number }[];
  providers: Provider[];
  costPerCaseUsd: number;
  active: EvalRun | null;
  runs: EvalRun[];
  summary: {
    runs: number;
    distinctCases: number;
    caseResults: number;
    failedCases: number;
    precision: Average;
    recall: Average;
    f1: Average;
    latencyMs: Average;
    costPerRun: Average;
  };
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  ...(body !== undefined && { body: JSON.stringify(body) }),
});

export const getSession = () => request<{ signedIn: boolean }>("/api/admin/session");
export const signIn = (password: string) =>
  request("/api/admin/session", json("POST", { password }));
export const signOut = () => request("/api/admin/session", json("DELETE"));
export const getOverview = () => request<Overview>("/api/admin/overview");
export const getChallenges = () => request<{ markdown: string }>("/api/admin/challenges");
export const startRun = (provider: Provider, caseIds: string[], confirmedCostUsd: number) =>
  request("/api/admin/runs", json("POST", { provider, caseIds, confirmedCostUsd }));
