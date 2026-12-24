/**
 * US dollars per million tokens, Claude API list prices checked 2026-12-24:
 * https://platform.claude.com/docs/en/about-claude/pricing
 */
interface Price {
  input: number;
  write5m: number;
  write1h: number;
  read: number;
  output: number;
}

const PRICES: Record<string, Price> = {
  "claude-opus-5-6": { input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  "claude-opus-5-5": { input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  "claude-opus-5": { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  "claude-opus-4-8": { input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  "claude-sonnet-5-6": { input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
  "claude-sonnet-5": { input: 2, write5m: 2.5, write1h: 4, read: 0.2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, write5m: 0.125, write1h: 0.2, read: 0.01, output: 0.5 },
};

/** Used for a model with no entry, so the spending cap errs on the safe side. */
const UNKNOWN: Price = { input: 10, write5m: 12.5, write1h: 20, read: 1, output: 50 };

/** Claude Haiku 5.5 costs more for prompts over this size. */
const HAIKU_LONG_PROMPT = 100_000;
const HAIKU_LONG: Price = { input: 0.5, write5m: 0.625, write1h: 1, read: 0.05, output: 2.5 };

export interface Tokens {
  input: number;
  write5m: number;
  write1h: number;
  read: number;
  output: number;
}

export function priceFor(model: string, promptTokens = 0): Price {
  if (model === "claude-haiku-5-5" && promptTokens > HAIKU_LONG_PROMPT) return HAIKU_LONG;
  return PRICES[model] ?? UNKNOWN;
}

export function costUsd(model: string, t: Tokens): number {
  const p = priceFor(model, t.input + t.write5m + t.write1h + t.read);
  return (t.input * p.input + t.write5m * p.write5m + t.write1h * p.write1h + t.read * p.read + t.output * p.output) / 1e6;
}

const ADDED_BY_API = 1000;

/** The dearest model a refused request can be moved to (Claude docs, "Fallback models"). */
const DEAREST_FALLBACK: Record<string, string> = {
  "claude-opus-5-6": "claude-opus-5",
  "claude-opus-5-5": "claude-opus-5",
  "claude-opus-5": "claude-opus-4-8",
  "claude-sonnet-5-6": "claude-sonnet-5",
  "claude-sonnet-5-5": "claude-sonnet-5",
};

export const dearestFallback = (model: string): string => DEAREST_FALLBACK[model] ?? model;

/** A deliberately high guess, made before a call, of what it could cost. */
export function worstCaseUsd(model: string, promptChars: number, maxTokens: number): number {
  // The extra covers what the API adds to a prompt, such as formatting instructions.
  const promptTokens = Math.ceil(promptChars / 3) + ADDED_BY_API;
  const p = priceFor(model, promptTokens);
  return (promptTokens * p.write5m + maxTokens * p.output) / 1e6;
}
