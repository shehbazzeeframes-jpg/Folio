/** Server only. Every AI call in the product goes through the provider made here. */
import { AnthropicLlm } from "./anthropic.js";
import { DemoLlm, type DemoOptions } from "./demo.js";
import type { Ledger } from "./ledger.js";
import type { Llm } from "./llm.js";
import { aiMode } from "./mode.js";

/** `demo` says which sample book answers in demo mode; the real API ignores it. */
export function createLlm(ledger: Ledger, run: string, demo: DemoOptions = {}): Llm {
  return aiMode() === "claude" ? new AnthropicLlm(ledger, run) : new DemoLlm(demo);
}
