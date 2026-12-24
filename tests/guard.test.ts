/**
 * DM-1: one provider interface, and no way around it to the paid API.
 * The first block reads the source, so code added later is checked too.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AnthropicLlm } from "../src/server/ai/anthropic.js";
import { DemoLlm } from "../src/server/ai/demo.js";
import { Ledger } from "../src/server/ai/ledger.js";
import { createLlm } from "../src/server/ai/provider.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const CLIENT = "src/server/ai/anthropic.ts";
const PROVIDER = "src/server/ai/provider.ts";

const CODE = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"];
const SKIP_ANYWHERE = ["node_modules", ".git", ".next"];
const SKIP_AT_ROOT = ["tests", "runs", "docs", "dist", "coverage"];

interface Source {
  path: string;
  text: string;
}

function sources(dir = REPO): Source[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const skip = SKIP_ANYWHERE.includes(entry.name) || (dir === REPO && SKIP_AT_ROOT.includes(entry.name));
      return skip ? [] : sources(full);
    }
    if (!CODE.includes(extname(entry.name))) return [];
    return [{ path: relative(REPO, full).replaceAll("\\", "/"), text: readFileSync(full, "utf8") }];
  });
}

function violations(files: Source[]): string[] {
  return files.flatMap(({ path, text }) => {
    const found: string[] = [];
    const rule = (broken: boolean, what: string) => broken && found.push(`${path}: ${what}`);
    rule(path !== CLIENT && /["'`](@anthropic-ai\/|@ai-sdk\/|@langchain\/)/.test(text), "imports an AI SDK");
    rule(/api\.anthropic\.com/.test(text), "calls the API by its address");
    rule(path !== PROVIDER && /["'`][^"'`\n]*\/anthropic(\.[jt]s)?["'`]/.test(text), "imports the paid module");
    rule(path !== PROVIDER && /new\s+AnthropicLlm\b/.test(text), "builds AnthropicLlm");
    if (path === CLIENT) {
      rule((text.match(/new\s+Anthropic\s*\(/g) ?? []).length !== 1, "makes the paid client in more than one place");
      rule(/export\s+(\{[^}]*\b(Anthropic|paidClient)\b|(async\s+)?function\s+paidClient|\*[^;\n]*@anthropic)/.test(text), "exports the paid client");
    }
    return found;
  });
}

describe("DM-1: only the provider can reach the paid API", () => {
  it("DM-1: no source file imports the SDK or builds AnthropicLlm outside the provider", () => {
    const files = sources();
    expect(files.map((f) => f.path)).toEqual(expect.arrayContaining([CLIENT, PROVIDER, "scripts/phase0.ts", "scripts/common.ts"]));
    expect(violations(files)).toEqual([]);
  });

  it("DM-1: the check above does report each way around the provider", () => {
    const bad: Source[] = [
      { path: "src/app/api/a.ts", text: 'import Anthropic from "@anthropic-ai/sdk";' },
      { path: "src/app/api/b.ts", text: 'const sdk = await import("@anthropic-ai/sdk");' },
      { path: "scripts/c.ts", text: 'const sdk = require("@anthropic-ai/bedrock-sdk");' },
      { path: "src/server/d.ts", text: 'await fetch("https://api.anthropic.com/v1/messages");' },
      { path: "src/server/e.ts", text: 'import * as paid from "./ai/anthropic.js";' },
      { path: "src/server/f.ts", text: 'export { AnthropicLlm } from "@/server/ai/anthropic";' },
      { path: "src/server/g.ts", text: "const llm = new AnthropicLlm(ledger, run, client);" },
      { path: CLIENT, text: "const a = new Anthropic(); const b = new Anthropic();" },
      { path: CLIENT, text: "const a = new Anthropic(); export function paidClient() {}" },
    ];
    for (const file of bad) expect(violations([file]), file.text).not.toEqual([]);
  });
});

describe("DM-1: the provider and the paid class obey AI_MODE", () => {
  const request = { role: "writer" as const, step: "s", system: "rules", files: [], blocks: [{ text: "go" }] };
  let dir: string;
  let ledger: Ledger;
  let fetched: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "folio-guard-"));
    ledger = new Ledger(join(dir, "usage.jsonl"), 25);
    fetched = vi.fn(() => Promise.reject(new Error("no network in this test")));
    vi.stubGlobal("fetch", fetched);
    // Keys are present throughout: they must not matter in demo mode.
    vi.stubEnv("ANTHROPIC_API_KEY", "fake-key");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "fake-token");
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://127.0.0.1:9");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([undefined, "", "demo"])("DM-1: AI_MODE=%j gives the demo provider and no paid class", async (mode) => {
    vi.stubEnv("AI_MODE", mode);
    const llm = createLlm(ledger, "r");
    expect(llm).toBeInstanceOf(DemoLlm);
    expect(llm).not.toBeInstanceOf(AnthropicLlm);
    expect(() => new AnthropicLlm(ledger, "r")).toThrow("Demo mode never calls the paid API");
    expect(() => new AnthropicLlm(ledger, "r", undefined)).toThrow("Demo mode never calls the paid API");

    // Whatever the demo provider answers, nothing leaves the machine and nothing is spent.
    await llm.text(request).catch(() => {});
    await llm.json(request, z.object({ a: z.string() })).catch(() => {});
    expect(fetched).not.toHaveBeenCalled();
    expect(ledger.all()).toEqual([]);
  });

  it.each(["Demo", "Claude", "CLAUDE", "claude ", "live", "true"])("DM-1: AI_MODE=%j stops with an error", (mode) => {
    vi.stubEnv("AI_MODE", mode);
    expect(() => createLlm(ledger, "r")).toThrow("AI_MODE must be");
    expect(() => new AnthropicLlm(ledger, "r")).toThrow("AI_MODE must be");
  });

  it("DM-7: the one setting makes the same provider call give the paid class", () => {
    vi.stubEnv("AI_MODE", "claude");
    expect(createLlm(ledger, "r")).toBeInstanceOf(AnthropicLlm);
  });
});
