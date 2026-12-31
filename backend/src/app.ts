import express from "express";
import type { LlmClient } from "./ai/llmClient.js";
import type { Store } from "./db.js";
import { errorHandler, notFound } from "./errors.js";
import { adminRouter, type AdminDeps } from "./routes/admin.js";
import { analyzeRouter } from "./routes/analyze.js";
import { documentsRouter } from "./routes/documents.js";

export interface AppDeps {
  store: Store;
  uploadDir: string;
  llm: LlmClient;
  admin: AdminDeps;
}

export function createApp({ store, uploadDir, llm, admin }: AppDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());
  app.use("/api/documents", documentsRouter(store, uploadDir));
  app.use("/api/analyze", analyzeRouter(store, llm));
  app.use("/api/admin", adminRouter(admin));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
