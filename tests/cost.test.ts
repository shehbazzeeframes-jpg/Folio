/**
 * US-03. The logging tests run the real SDK against a pretend server, so nothing
 * leaves the machine and nothing is billed.
 */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AnthropicLlm } from "../src/server/ai/anthropic.js";
import { forEveryBook } from "../src/server/ai/batch.js";
import { Ledger } from "../src/server/ai/ledger.js";
import { runBook, type BookInput } from "../src/server/ai/pipeline.js";
import { writeCostReport } from "../src/server/ai/report.js";
import { countWords } from "../src/server/ai/text.js";
import { FakeLlm } from "./fake.js";

let dir: string;
let ledger: Ledger;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "folio-"));
  ledger = new Ledger(join(dir, "usage.jsonl"), 25);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const request = { role: "writer" as const, step: "chapter 1 scene 1", system: "rules", files: [], blocks: [{ text: "go" }] };

const start = {
  type: "message_start",
  message: {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-6",
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 1200, cache_creation_input_tokens: 300, cache_read_input_tokens: 5000, output_tokens: 1 },
  },
};
const opening = [
  start,
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "It rained all night on the roof." } },
];
const ending = [
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 800 } },
  { type: "message_stop" },
];

/** A real SDK client whose network is the function given. */
function client(respond: () => Response | Promise<Response>): Anthropic {
  return new Anthropic({ apiKey: "test-key", maxRetries: 0, fetch: async () => respond() });
}

function stream(events: object[], breakAfter = false): Response {
  const encoder = new TextEncoder();
  const chunks = events.map((e) => encoder.encode(`event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`));
  const body = new ReadableStream({
    pull(controller) {
      const next = chunks.shift();
      if (next) controller.enqueue(next);
      else if (breakAfter) controller.error(new Error("socket closed"));
      else controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

const onlyRow = () => {
  expect(ledger.all()).toHaveLength(1);
  return ledger.all()[0]!;
};

describe("US-03.1: every call is recorded", () => {
  it("US-03.1: a finished call records role, model, tokens and cost", async () => {
    const llm = new AnthropicLlm(ledger, "r/b", client(() => stream([...opening, ...ending])));
    await llm.text(request);
    expect(onlyRow()).toMatchObject({
      role: "writer",
      model: "claude-opus-5-6",
      inputTokens: 1200,
      cacheWriteTokens: 300,
      cachedTokens: 5000,
      outputTokens: 800,
      stopReason: "end_turn",
      estimated: false,
    });
    expect(onlyRow().costUsd).toBeCloseTo((1200 * 4 + 300 * 5 + 5000 * 0.2 + 800 * 20) / 1e6, 8);
  });

  it("US-03.1: a reply that breaks part way keeps its input tokens and is priced at its ceiling", async () => {
    const llm = new AnthropicLlm(ledger, "r/b", client(() => stream(opening, true)));
    await expect(llm.text(request)).rejects.toThrow();
    const row = onlyRow();
    expect(row).toMatchObject({ inputTokens: 1200, cacheWriteTokens: 300, cachedTokens: 5000, stopReason: "interrupted", estimated: true });
    expect(row.outputTokens).toBeGreaterThan(1);
    expect(row.costUsd).toBeCloseTo((1200 * 4 + 300 * 5 + 5000 * 0.2 + 16_000 * 20) / 1e6, 8);
  });

  it("US-03.1: an error sent inside the stream is recorded too", async () => {
    const error = { type: "error", error: { type: "overloaded_error", message: "Overloaded" } };
    const llm = new AnthropicLlm(ledger, "r/b", client(() => stream([...opening, error])));
    await expect(llm.text(request)).rejects.toThrow();
    expect(onlyRow()).toMatchObject({ inputTokens: 1200, stopReason: "interrupted", estimated: true });
  });

  it.each([400, 401, 429, 529])("US-03.1: HTTP %i before any reply leaves a row with no charge", async (status) => {
    const body = JSON.stringify({ type: "error", error: { type: "api_error", message: "no" } });
    const llm = new AnthropicLlm(ledger, "r/b", client(() => new Response(body, { status })));
    await expect(llm.text(request)).rejects.toThrow();
    expect(onlyRow()).toMatchObject({
      role: "writer",
      model: "claude-opus-5-6",
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      stopReason: `failed (HTTP ${status})`,
      estimated: false,
    });
  });

  it("US-03.1: a lost connection leaves a row marked as an estimate", async () => {
    const llm = new AnthropicLlm(
      ledger,
      "r/b",
      client(() => Promise.reject(new Error("network down"))),
    );
    await expect(llm.text(request)).rejects.toThrow();
    expect(onlyRow()).toMatchObject({ costUsd: 0, estimated: true });
    expect(onlyRow().stopReason).toMatch(/^failed/);
  });

  it("US-03.1: no manuscript or error text goes into the log", async () => {
    const body = JSON.stringify({ type: "error", error: { type: "api_error", message: "SECRET-DETAIL" } });
    const llm = new AnthropicLlm(ledger, "r/b", client(() => new Response(body, { status: 400 })));
    await expect(llm.text({ ...request, blocks: [{ text: "MY-MANUSCRIPT" }] })).rejects.toThrow();
    const log = readFileSync(join(dir, "usage.jsonl"), "utf8");
    expect(log).not.toContain("SECRET-DETAIL");
    expect(log).not.toContain("MY-MANUSCRIPT");
    expect(log).not.toContain("test-key");
  });
});

const input: BookInput = {
  id: "b",
  idea: "A night count",
  genre: "thriller",
  style: "cinematic",
  answers: {},
  plannedChapters: 6,
  draftChapters: 5,
  wordsPerChapter: 1000,
};

describe("US-03.2: the cost report", () => {
  it("US-03.2: shows total cost, cost per 10,000 words and cost by role for a 5-chapter run", async () => {
    const runDir = join(dir, "t");
    mkdirSync(runDir);
    const state = await runBook(new FakeLlm(), input, join(runDir, "b"));
    const words = state.chapters.reduce((n, c) => n + countWords(c.text), 0);
    const add = (run: string, role: "architect" | "writer" | "judge", step: string, costUsd: number) =>
      ledger.add({
        at: "",
        run,
        step,
        role,
        model: "claude-opus-5-6",
        inputTokens: 10,
        outputTokens: 20,
        cachedTokens: 30,
        cacheWriteTokens: 40,
        costUsd,
        stopReason: "end_turn",
        fallback: false,
        estimated: false,
      });
    add("t/b", "architect", "blueprint", 0.5);
    add("t/b", "writer", "chapter 1 scene 1", 1.5);
    add("t/b/score", "judge", "judge 1", 0.25);
    add("other/b", "writer", "chapter 1 scene 1", 9);

    const report = writeCostReport(join(dir, "usage.jsonl"), runDir, "t")!;
    expect(report).toBe(readFileSync(join(runDir, "cost.md"), "utf8"));
    expect(report).toContain("Total: **$2.2500**");
    const per = (value: number) => `$${((value / words) * 10_000).toFixed(4)}`;
    expect(report).toContain(`| b | 5 | ${words} | $2.0000 | $0.2500 | $2.2500 | ${per(2)} | ${per(1.5)} |`);
    expect(report).toContain("| architect | 1 | 10 | 40 | 30 | 20 | $0.5000 |");
    expect(report).toContain("| writer | 1 | 10 | 40 | 30 | 20 | $1.5000 |");
    expect(report).toContain("| judge | 1 | 10 | 40 | 30 | 20 | $0.2500 |");
  });

  it("US-03.2: says nothing is logged instead of reporting zero", () => {
    expect(writeCostReport(join(dir, "usage.jsonl"), join(dir, "none"), "none")).toBeNull();
  });
});

describe("US-03.3: automatic fixing runs at most once", () => {
  const editorCalls = (llm: FakeLlm) => llm.requests.filter((r) => r.role === "editor").map((r) => r.step);

  it("US-03.3: each chapter with serious findings is reviewed and fixed one time", async () => {
    const llm = new FakeLlm();
    const state = await runBook(llm, input, join(dir, "once"));
    expect(editorCalls(llm)).toEqual([1, 2, 3, 4, 5].map((n) => `chapter ${n} edit`));
    for (const chapter of state.chapters) {
      expect(chapter.applied).toBe(1);
      expect(chapter.text.match(/Rain\./g)).toHaveLength(1);
    }
  });

  it("US-03.3: resuming after a later failure does not review or fix again", async () => {
    const book = join(dir, "resumed");
    const first = new FakeLlm();
    first.failAt = "chapter 1 memory";
    await expect(runBook(first, { ...input, draftChapters: 1 }, book)).rejects.toThrow("boom");

    const second = new FakeLlm();
    const state = await runBook(second, { ...input, draftChapters: 1 }, book);
    expect(second.requests.map((r) => r.step)).toEqual(["chapter 1 memory"]);
    expect(state.chapters[0]!.applied).toBe(1);
  });
});

describe("US-03.1: nothing paid for goes missing", () => {
  const row = { at: "", run: "r/b", step: "s", role: "writer" as const, model: "claude-opus-5-6" };
  const counts = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0, fallback: false };
  const log = () => join(dir, "usage.jsonl");

  it("US-03.1: a call is on record before it ends, and counted once after it ends", async () => {
    let release!: (r: Response) => void;
    const llm = new AnthropicLlm(ledger, "r/b", client(() => new Promise<Response>((resolve) => (release = resolve))));
    const running = llm.text(request);
    // What another process would see if this one were killed now.
    const seen = new Ledger(log(), 25).all();
    expect(seen).toMatchObject([{ role: "writer", stopReason: "in flight", estimated: true }]);
    expect(seen[0]!.costUsd).toBeGreaterThan(0.3);

    await new Promise((resolve) => setTimeout(resolve, 20));
    release(stream([...opening, ...ending]));
    await running;
    const after = new Ledger(log(), 25);
    expect(after.all()).toMatchObject([{ stopReason: "end_turn", estimated: false }]);
    expect(after.spent()).toBeCloseTo(ledger.spent(), 10);
  });

  it("US-03.1: the amount held covers both attempts of a fallback that runs to the limit", async () => {
    const full = { input_tokens: 1200, output_tokens: 16_000 };
    const iterations = [
      { type: "message", model: "claude-opus-5-6", ...full },
      { type: "fallback_message", model: "claude-opus-4-8", ...full },
    ];
    const done = { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { ...full, iterations } };
    let held = 0;
    const llm = new AnthropicLlm(
      ledger,
      "r/b",
      client(() => {
        held = ledger.spent();
        return stream([...opening, ending[0]!, done, ending[2]!]);
      }),
    );
    await llm.text(request);
    expect(onlyRow().costUsd).toBeGreaterThan(0.7);
    expect(onlyRow().costUsd).toBeLessThanOrEqual(held);
  });

  it("US-03.1: a log that cannot be read stops spending instead of counting as zero", async () => {
    ledger.add({ ...row, ...counts, costUsd: 24, stopReason: "end_turn", estimated: false });
    writeFileSync(log(), readFileSync(log(), "utf8"), "utf16le");
    let called = false;
    const llm = new AnthropicLlm(new Ledger(log(), 25), "r/b", client(() => ((called = true), stream([...opening, ...ending]))));
    await expect(llm.text(request)).rejects.toThrow("cannot be read");
    expect(called).toBe(false);
  });

  it("US-03.1: a line cut short does not stop the log being read or written", () => {
    ledger.add({ ...row, ...counts, costUsd: 1, stopReason: "end_turn", estimated: false });
    appendFileSync(log(), '{"at":"2026","run":"r/b","st');
    const reopened = new Ledger(log(), 25);
    expect(reopened).toMatchObject({ damaged: 1 });
    reopened.add({ ...row, ...counts, costUsd: 2, stopReason: "end_turn", estimated: false });
    expect(new Ledger(log(), 25).spent()).toBeCloseTo(3);
    expect(writeCostReport(log(), join(dir, "r"), "r")).toContain("Unreadable lines in the usage log: 1");
  });

  it("US-03.1: a break after a fallback took over also counts the attempt that declined", async () => {
    const hop = {
      type: "content_block_start",
      index: 0,
      content_block: { type: "fallback", from: { model: "claude-opus-5-6" }, to: { model: "claude-opus-4-8" } },
    };
    const events = [start, hop, { type: "content_block_stop", index: 0 }];
    const llm = new AnthropicLlm(ledger, "r/b", client(() => stream(events, true)));
    await expect(llm.text(request)).rejects.toThrow();
    const logged = onlyRow();
    expect(logged.fallback).toBe(true);
    // More than the fallback's own ceiling: the declined attempt is added on top.
    expect(logged.costUsd).toBeGreaterThan(0.6);
  });

  it("US-03.1: one book failing waits for the others, so their calls are logged", async () => {
    let finished = 0;
    const { results, failures } = await forEveryBook(["bad", "good", "slow"], async (id) => {
      if (id === "bad") throw new Error("refused");
      await new Promise((resolve) => setTimeout(resolve, id === "slow" ? 30 : 5));
      finished++;
      return id;
    });
    expect(finished).toBe(2);
    expect(results).toEqual(["good", "slow"]);
    expect(failures).toEqual(["bad: refused"]);
  });
});
