import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Ledger } from "../src/server/ai/ledger.js";
import { aiMode } from "../src/server/ai/mode.js";
import type { BookInput } from "../src/server/ai/pipeline.js";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const RUNS = join(ROOT, "runs");

export function openLedger(capUsd: number): Ledger {
  return new Ledger(join(RUNS, "usage.jsonl"), capUsd);
}

/** For commands that need the real, billed model. Settings already in the environment win over .env.local. */
export function requireRealAi(): void {
  const env = join(ROOT, ".env.local");
  if (existsSync(env)) process.loadEnvFile(env);
  if (aiMode() !== "claude") {
    console.error("Demo mode: this command uses the real, billed AI, so it did nothing. To run it, set AI_MODE=claude and ANTHROPIC_API_KEY in .env.local (see .env.example).");
    process.exit(1);
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if ((!key || key === "your-key-here") && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error("No API key. Add ANTHROPIC_API_KEY=... to .env.local (see .env.example).");
    process.exit(1);
  }
}

export function fixture(id: string): BookInput {
  if (!/^[a-z][a-z-]*$/.test(id)) throw new Error(`Not a fixture name: ${id}`);
  return JSON.parse(readFileSync(join(ROOT, "fixtures", `${id}.json`), "utf8")) as BookInput;
}
