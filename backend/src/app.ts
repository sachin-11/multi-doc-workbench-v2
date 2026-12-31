import express from "express";
import type { Store } from "./db.js";
import { errorHandler, notFound } from "./errors.js";
import type { LlmProvider } from "./llm/index.js";
import { analyzeRouter } from "./routes/analyze.js";
import { documentsRouter } from "./routes/documents.js";

export interface AppDeps {
  store: Store;
  uploadDir: string;
  llm: LlmProvider;
}

export function createApp({ store, uploadDir, llm }: AppDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());
  app.use("/api/documents", documentsRouter(store, uploadDir));
  app.use("/api/analyze", analyzeRouter(store, llm));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
