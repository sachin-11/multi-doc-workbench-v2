import { afterEach, expect, test, vi } from "vitest";
import { analyze, type Progress } from "../src/api";

afterEach(() => vi.unstubAllGlobals());

function respond(chunks: string[], init?: ResponseInit) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  vi.stubGlobal("fetch", async () => new Response(body, init));
}

test("reads progress and the result, even when a line is split across chunks", async () => {
  respond([
    '{"type":"progress","step":"extract","done":0,"total":1}\n{"type":"prog',
    'ress","step":"verify"}\n',
    '{"type":"result","analysis":{"id":"x"}}\n',
  ]);
  const steps: Progress["step"][] = [];
  expect(await analyze([], "", (progress) => steps.push(progress.step))).toEqual({ id: "x" });
  expect(steps).toEqual(["extract", "verify"]);
});

test("reports errors sent in the stream, before it, and a stream that breaks off", async () => {
  respond(['{"type":"error","error":{"code":"c","message":"later"}}\n']);
  await expect(analyze([], "", () => {})).rejects.toThrow("later");
  respond(['{"error":{"code":"c","message":"bad input"}}'], { status: 400 });
  await expect(analyze([], "", () => {})).rejects.toThrow("bad input");
  respond([], { status: 502 });
  await expect(analyze([], "", () => {})).rejects.toThrow("Cannot reach the backend");
  respond(['{"type":"progress","step":"verify"}\n']);
  await expect(analyze([], "", () => {})).rejects.toThrow("connection");
});
