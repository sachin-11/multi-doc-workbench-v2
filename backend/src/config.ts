import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

// Resolves to backend/ from both src/ (tsx) and dist/ (compiled).
export const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Evaluation results, one JSON file per run. */
export const EVAL_RUNS_DIR = path.join(BACKEND_ROOT, "data", "eval-runs");

const envSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LLM_PROVIDER: z.enum(["mock", "anthropic"]).default("mock"),
    ANTHROPIC_API_KEY: z.string().trim().optional(),
    ANTHROPIC_WORKSPACE_ID: z.string().trim().optional(),
    // Blank means not set, which turns the admin panel off.
    ADMIN_PASSWORD: z.union([z.literal(""), z.string().min(8, "use at least 8 characters")]).optional(),
  })
  .refine((env) => env.LLM_PROVIDER !== "anthropic" || env.ANTHROPIC_API_KEY, {
    path: ["ANTHROPIC_API_KEY"],
    message: "required when LLM_PROVIDER=anthropic",
  });

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
