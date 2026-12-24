/** Server only. Every AI call in the product goes through the provider made here. */
import { AnthropicLlm } from "./anthropic.js";
import { DemoLlm } from "./demo.js";
import type { Ledger } from "./ledger.js";
import type { Llm } from "./llm.js";
import { aiMode } from "./mode.js";

export function createLlm(ledger: Ledger, run: string): Llm {
  return aiMode() === "claude" ? new AnthropicLlm(ledger, run) : new DemoLlm();
}
