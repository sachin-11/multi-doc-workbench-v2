import fs from "node:fs/promises";
import { Router } from "express";
import { z } from "zod";
import type { AdminAuth } from "../auth.js";
import { HttpError } from "../errors.js";
import { listCases } from "../eval/cases.js";
import { estimateCost, summarize, type EvalRunner, type Provider } from "../eval/runner.js";

export interface AdminDeps {
  auth: AdminAuth;
  runner: EvalRunner;
  /** Providers that can run, given the configured keys. */
  providers: Provider[];
  challengesFile: string;
}

const signInBody = z.strictObject({ password: z.string().max(1000) });
const runBody = z.strictObject({
  provider: z.enum(["mock", "anthropic"]),
  caseIds: z.array(z.string()).min(1),
  /** The estimate that the user saw and accepted. */
  confirmedCostUsd: z.number(),
});

export function adminRouter({ auth, runner, providers, challengesFile }: AdminDeps): Router {
  const router = Router();
  router.use(auth.requireEnabled);

  router.get("/session", (req, res) => {
    res.json({ signedIn: auth.isSignedIn(req) });
  });
  router.post("/session", (req, res) => {
    auth.signIn(res, signInBody.parse(req.body).password);
    res.json({ signedIn: true });
  });
  router.delete("/session", (req, res) => {
    auth.signOut(req, res);
    res.json({ signedIn: false });
  });

  router.use(auth.requireSession);

  router.get("/overview", async (_req, res) => {
    const [cases, runs] = await Promise.all([listCases(), runner.list()]);
    res.json({
      cases: cases.map(({ id, expected }) => ({
        id,
        title: expected.title,
        documents: expected.documents.length,
        discrepancies: expected.discrepancies.length,
        traps: expected.traps.length,
      })),
      providers,
      costPerCaseUsd: estimateCost("anthropic", 1),
      active: runner.active,
      runs,
      summary: summarize(runs),
    });
  });

  router.post("/runs", async (req, res) => {
    const { provider, caseIds, confirmedCostUsd } = runBody.parse(req.body);
    if (!providers.includes(provider)) {
      throw new HttpError(400, "provider_unavailable", "ANTHROPIC_API_KEY is not set");
    }
    const estimate = estimateCost(provider, new Set(caseIds).size);
    if (confirmedCostUsd !== estimate) {
      const message = `This run costs about $${estimate.toFixed(2)}. Confirm that amount first.`;
      throw new HttpError(409, "cost_not_confirmed", message, { estimatedCostUsd: estimate });
    }
    const { run, finished } = await runner.start(provider, caseIds);
    finished.catch((err: unknown) => console.error("Evaluation run stopped:", err));
    res.status(202).json({ run });
  });

  // Read on every request, so that edits to the file show up without a restart.
  router.get("/challenges", async (_req, res) => {
    const markdown = await fs.readFile(challengesFile, "utf8").catch(() => "");
    res.json({ markdown });
  });

  return router;
}
