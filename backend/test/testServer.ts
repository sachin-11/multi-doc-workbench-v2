import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { MockClient } from "../src/ai/mockClient.js";
import { createApp } from "../src/app.js";
import { AdminAuth } from "../src/auth.js";
import { openStore } from "../src/db.js";
import { EvalRunner } from "../src/eval/runner.js";

/** Starts the API on a free port with the mock LLM and temporary storage. */
export async function startTestServer({ adminPassword }: { adminPassword?: string } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workbench-"));
  const uploadDir = path.join(dir, "uploads");
  fs.mkdirSync(uploadDir);
  const challengesFile = path.join(dir, "challenges.md");
  const store = openStore(":memory:");
  const llm = new MockClient();
  const runner = new EvalRunner(path.join(dir, "eval-runs"), () => new MockClient());
  const app = createApp({
    store,
    uploadDir,
    llm,
    admin: { auth: new AdminAuth(adminPassword), runner, providers: ["mock"], challengesFile },
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    uploadDir,
    challengesFile,
    store,
    llm,
    runner,
    async stop() {
      await new Promise((resolve) => server.close(resolve));
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
