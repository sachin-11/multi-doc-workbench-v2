import fs from "node:fs";
import { afterEach, beforeEach, expect, test } from "vitest";
import { loadConfig } from "../src/config.js";
import { startTestServer } from "./testServer.js";

const PASSWORD = "correct horse";
let server: Awaited<ReturnType<typeof startTestServer>>;
let cookie: string;

beforeEach(async () => {
  cookie = "";
  server = await startTestServer({ adminPassword: PASSWORD });
});
afterEach(() => server.stop());

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(`${server.base}/api/admin${url}`, {
    method,
    headers: { cookie, "content-type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as any, setCookie: res.headers.get("set-cookie") };
}

async function signIn() {
  const res = await call("POST", "/session", { password: PASSWORD });
  cookie = res.setCookie!.split(";")[0]!;
  return res;
}

test("everything needs a session", async () => {
  expect((await call("GET", "/session")).body).toEqual({ signedIn: false });
  const run = { provider: "mock", caseIds: ["samples"], confirmedCostUsd: 0 };
  expect((await call("GET", "/overview")).status).toBe(401);
  expect((await call("GET", "/challenges")).status).toBe(401);
  expect((await call("POST", "/runs", run)).status).toBe(401);
  cookie = "admin_session=forged";
  expect((await call("GET", "/overview")).status).toBe(401);
});

test("signs in with a safe cookie, and out again", async () => {
  const { status, setCookie } = await signIn();
  expect(status).toBe(200);
  expect(setCookie).toMatch(/HttpOnly/);
  expect(setCookie).toMatch(/SameSite=Strict/);
  expect((await call("GET", "/overview")).status).toBe(200);
  await call("DELETE", "/session");
  expect((await call("GET", "/overview")).status).toBe(401); // the old token is dead
});

test("blocks sign-in after repeated wrong passwords", async () => {
  for (let i = 0; i < 5; i++) {
    expect((await call("POST", "/session", { password: "wrong" })).status).toBe(401);
  }
  expect((await call("POST", "/session", { password: PASSWORD })).status).toBe(429);
});

test("is off without a password", async () => {
  await server.stop();
  server = await startTestServer();
  for (const url of ["/session", "/overview"]) {
    expect((await call("GET", url)).body.error.code).toBe("admin_disabled");
  }
  expect(loadConfig({ ADMIN_PASSWORD: "" }).ADMIN_PASSWORD).toBe("");
  expect(() => loadConfig({ ADMIN_PASSWORD: "short" })).toThrow(/ADMIN_PASSWORD/);
});

test("starts empty, runs only when confirmed, then lists the run", async () => {
  await signIn();
  const before = (await call("GET", "/overview")).body;
  expect(before).toMatchObject({ runs: [], active: null, summary: { runs: 0, precision: { value: null } } });
  expect(before.cases).toHaveLength(5);

  const run = { provider: "mock", caseIds: ["format-only"], confirmedCostUsd: 0 };
  expect((await call("POST", "/runs", { ...run, confirmedCostUsd: 9 })).body.error.code).toBe("cost_not_confirmed");
  expect((await call("POST", "/runs", { ...run, provider: "anthropic" })).body.error.code).toBe("provider_unavailable");
  expect((await call("POST", "/runs", { ...run, confirmedCostUsd: undefined })).status).toBe(400);
  expect(await server.runner.list()).toEqual([]);

  const started = await call("POST", "/runs", run);
  expect(started.status).toBe(202);
  await expect.poll(async () => (await call("GET", "/overview")).body.runs).toMatchObject([
    { id: started.body.run.id, status: "completed", results: [{ caseId: "format-only" }] },
  ]);
});

test("serves the current challenges file", async () => {
  await signIn();
  expect((await call("GET", "/challenges")).body).toEqual({ markdown: "" });
  fs.writeFileSync(server.challengesFile, "## One");
  expect((await call("GET", "/challenges")).body).toEqual({ markdown: "## One" });
});
