import type { Config } from "../config.js";
import { AnthropicClient } from "./anthropicClient.js";
import type { LlmClient } from "./llmClient.js";
import { MockClient } from "./mockClient.js";

export function createLlmClient(config: Config): LlmClient {
  if (config.LLM_PROVIDER === "mock") return new MockClient();
  if (!config.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required");
  return new AnthropicClient(config.ANTHROPIC_API_KEY, config.ANTHROPIC_WORKSPACE_ID);
}
