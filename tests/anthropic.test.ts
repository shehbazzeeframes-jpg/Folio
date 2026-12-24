import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { AnthropicLlm } from "../src/server/ai/anthropic.js";
import { BudgetExceededError, Ledger } from "../src/server/ai/ledger.js";
import { RefusalError } from "../src/server/ai/llm.js";

const usage = { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const reply = (text: string, extra: object = {}) => ({
  model: "claude-opus-5-6",
  stop_reason: "end_turn",
  content: [{ type: "text", text }],
  usage,
  ...extra,
});

/** A stand-in for the SDK client that returns the queued replies in order. */
function stub(queue: (object | Error)[], sent: Record<string, unknown>[] = []) {
  return {
    beta: {
      messages: {
        stream(params: Record<string, unknown>) {
          sent.push(params);
          const next = queue.shift()!;
          let listener: (e: { type: string }) => void = () => {};
          return {
            on(name: string, fn: (e: { type: string }) => void) {
              if (name === "streamEvent") listener = fn;
            },
            async finalMessage() {
              listener({ type: "message_start" });
              if (next instanceof Error) throw next;
              return next;
            },
          };
        },
      },
    },
  } as unknown as Anthropic;
}

const request = { role: "writer" as const, step: "s", system: "rules", files: [], blocks: [{ text: "go" }] };
let dir: string;
let ledger: Ledger;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "folio-"));
  ledger = new Ledger(join(dir, "usage.jsonl"), 25);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("US-03.1: each call is recorded, within the cap", () => {
  it("records tokens and cost, and asks for fallbacks on the writing model", async () => {
    const sent: Record<string, unknown>[] = [];
    const llm = new AnthropicLlm(ledger, "r", stub([reply("Hello")], sent));
    expect(await llm.text(request)).toBe("Hello");
    expect(ledger.spent()).toBeCloseTo(0.024);
    expect(sent[0]!.fallbacks).toBe("default");
    expect(ledger.all("r")[0]!.outputTokens).toBe(1000);
    expect(new Ledger(join(dir, "usage.jsonl"), 25).spent()).toBeCloseTo(0.024);
  });

  it("does not ask for fallbacks on the small model", async () => {
    const sent: Record<string, unknown>[] = [];
    const llm = new AnthropicLlm(ledger, "r", stub([reply("ok", { model: "claude-haiku-5-5" })], sent));
    await llm.text({ ...request, role: "memory" });
    expect(sent[0]).not.toHaveProperty("fallbacks");
  });

  it("bills every attempt when a fallback answered", async () => {
    const iterations = [
      { type: "message", model: "claude-opus-5-6", ...usage, output_tokens: 0 },
      { type: "fallback_message", model: "claude-opus-4-8", ...usage },
    ];
    const llm = new AnthropicLlm(ledger, "r", stub([reply("ok", { model: "claude-opus-4-8", usage: { ...usage, iterations } })]));
    await llm.text(request);
    expect(ledger.spent()).toBeCloseTo(0.004 + 0.03);
    expect(ledger.all()[0]!.fallback).toBe(true);
  });

  it("reports a refusal and still counts its cost", async () => {
    const refused = reply("", { stop_reason: "refusal", stop_details: { category: "cyber", explanation: "No." } });
    const llm = new AnthropicLlm(ledger, "r", stub([refused]));
    await expect(llm.text(request)).rejects.toThrow(RefusalError);
    expect(ledger.all()).toHaveLength(1);
    expect(ledger.spent()).toBeGreaterThan(0);
  });

  it("counts a cut-off reply once, at its real cost", async () => {
    const llm = new AnthropicLlm(ledger, "r", stub([reply("half", { stop_reason: "max_tokens" })]));
    await expect(llm.text(request)).rejects.toThrow("cut off");
    expect(ledger.all()).toHaveLength(1);
    expect(ledger.spent()).toBeCloseTo(0.024);
  });

  it("retries bad JSON once, then gives up", async () => {
    const schema = z.object({ a: z.string() });
    const good = new AnthropicLlm(ledger, "r", stub([reply("{oops"), reply('{"a":"x"}')]));
    expect(await good.json(request, schema)).toEqual({ a: "x" });
    const bad = new AnthropicLlm(ledger, "r", stub([reply('{"b":1}'), reply('{"b":1}')]));
    await expect(bad.json(request, schema)).rejects.toThrow("does not fit the schema");
    expect(ledger.all()).toHaveLength(4);
  });

  it("counts the worst case when a stream breaks", async () => {
    const llm = new AnthropicLlm(ledger, "r", stub([new Error("socket closed")]));
    await expect(llm.text(request)).rejects.toThrow("socket closed");
    expect(ledger.all()[0]!.estimated).toBe(true);
    expect(ledger.spent()).toBeGreaterThan(0.3);
  });

  it("refuses to start a call that could pass the cap", async () => {
    const sent: Record<string, unknown>[] = [];
    const llm = new AnthropicLlm(new Ledger(join(dir, "low.jsonl"), 0.1), "r", stub([reply("x")], sent));
    await expect(llm.text(request)).rejects.toThrow(BudgetExceededError);
    expect(sent).toHaveLength(0);
  });
});
