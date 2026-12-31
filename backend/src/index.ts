import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createLlmClient } from "./ai/index.js";
import { createApp } from "./app.js";
import { AdminAuth } from "./auth.js";
import { BACKEND_ROOT, EVAL_RUNS_DIR, loadConfig } from "./config.js";
import { openStore } from "./db.js";
import { EvalRunner } from "./eval/runner.js";

dotenv.config({ path: path.join(BACKEND_ROOT, ".env"), quiet: true });
const config = loadConfig(process.env);

// Private storage: nothing in this app serves files from data/.
const dataDir = path.join(BACKEND_ROOT, "data");
const uploadDir = path.join(dataDir, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const app = createApp({
  store: openStore(path.join(dataDir, "app.db")),
  uploadDir,
  llm: createLlmClient(config),
  admin: {
    auth: new AdminAuth(config.ADMIN_PASSWORD),
    runner: new EvalRunner(EVAL_RUNS_DIR, (provider) =>
      createLlmClient({ ...config, LLM_PROVIDER: provider }),
    ),
    providers: config.ANTHROPIC_API_KEY ? ["anthropic", "mock"] : ["mock"],
    challengesFile: path.join(BACKEND_ROOT, "..", "docs", "challenges.md"),
  },
});

// Loopback only: documents are open to anyone who can reach the API, and analyses cost money.
app.listen(config.PORT, "127.0.0.1", (err) => {
  if (err) throw err;
  console.log(`API on http://localhost:${config.PORT} (LLM: ${config.LLM_PROVIDER})`);
});
