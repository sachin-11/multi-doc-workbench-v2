import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createApp } from "./app.js";
import { BACKEND_ROOT, loadConfig } from "./config.js";
import { openStore } from "./db.js";
import { createLlmProvider } from "./llm/index.js";

dotenv.config({ path: path.join(BACKEND_ROOT, ".env"), quiet: true });
const config = loadConfig(process.env);

// Private storage: nothing in this app serves files from data/.
const dataDir = path.join(BACKEND_ROOT, "data");
const uploadDir = path.join(dataDir, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const app = createApp({
  store: openStore(path.join(dataDir, "app.db")),
  uploadDir,
  llm: createLlmProvider(config),
});

app.listen(config.PORT, (err) => {
  if (err) throw err;
  console.log(`API on http://localhost:${config.PORT} (LLM: ${config.LLM_PROVIDER})`);
});
