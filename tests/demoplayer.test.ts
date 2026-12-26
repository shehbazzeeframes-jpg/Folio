/** DM-2. The demo player: streaming, delays, errors on purpose, and the demo command. */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { DemoError, DemoLlm } from "../src/server/ai/demo.js";
import { demoInput, loadDemoBook } from "../src/server/ai/demobooks.js";
import type { LlmRequest } from "../src/server/ai/llm.js";
import { loadState, runBook } from "../src/server/ai/pipeline.js";
import { Brief } from "../src/server/ai/schemas.js";
import { Pretend } from "./pretend.js";

const request = (step: string, onText?: (piece: string) => void): LlmRequest => ({
  role: "writer",
  step,
  system: "",
  files: [],
  blocks: [],
  ...(onText ? { onText } : {}),
});

describe("DM-2: saved answers arrive as a real model's would", () => {
  const book = loadDemoBook("thriller");

  it("DM-2: a scene streams in small pieces that add up to the whole", async () => {
    const pieces: string[] = [];
    const text = await new DemoLlm({ sample: "thriller", delayMs: 0 }).text(request("chapter 1 scene 1", (p) => pieces.push(p)));
    expect(pieces.length).toBeGreaterThan(20);
    expect(pieces.join("")).toBe(text);
    expect(text).toBe(book.parts[0]![0]);
  });

  it("DM-2: there is a pause before each piece", async () => {
    const times: number[] = [];
    const llm = new DemoLlm({ sample: "thriller", delayMs: 15 });
    const started = Date.now();
    await llm.text(request("sample thriller minimal", () => times.push(Date.now())));
    expect(times[0]! - started).toBeGreaterThanOrEqual(10);
    expect(times.at(-1)! - started).toBeGreaterThanOrEqual(times.length * 10);
  });

  it("DM-2: an error asked for stops half way, and what arrived is kept", async () => {
    const pieces: string[] = [];
    const llm = new DemoLlm({ sample: "thriller", delayMs: 0, failAt: "chapter 1 scene 1" });
    await expect(llm.text(request("chapter 1 scene 1", (p) => pieces.push(p)))).rejects.toThrow(DemoError);
    const partial = pieces.join("");
    expect(partial.length).toBeGreaterThan(0);
    expect(partial.length).toBeLessThan(book.parts[0]![0]!.length);
    expect(book.parts[0]![0]!.startsWith(partial)).toBe(true);
    await expect(new DemoLlm({ sample: "thriller", delayMs: 0, failAt: "brief" }).json(request("brief"), Brief)).rejects.toThrow("on purpose");
  });

  it("DM-2: no sample, another genre, a sixth chapter or an unknown step say so", async () => {
    await expect(new DemoLlm().text(request("chapter 1 scene 1"))).rejects.toThrow("needs one of its sample books");
    await expect(new DemoLlm({ sample: "fantasy" }).text(request("chapter 1 scene 1"))).rejects.toThrow("romance, thriller, self-help");
    await expect(new DemoLlm({ sample: "thriller" }).json(request("chapter 6 plan"), z.unknown())).rejects.toThrow("chapters 1 to 5");
    await expect(new DemoLlm({ sample: "thriller" }).text(request("something else"))).rejects.toThrow("no saved sample");
  });

  it("DM-2: after a failure the same book carries on without repeating a scene", async () => {
    const dir = mkdtempSync(join(tmpdir(), "folio-resume-"));
    try {
      const input = { ...demoInput(book), draftChapters: 1 };
      const failing = new DemoLlm({ sample: "thriller", delayMs: 0, failAt: "chapter 1 scene 2" });
      await expect(runBook(failing, input, dir)).rejects.toThrow(DemoError);
      expect(loadState(dir).pending!.scenes).toEqual([book.parts[0]![0]]);
      const state = await runBook(new DemoLlm({ sample: "thriller", delayMs: 0 }), input, dir);
      expect(state.chapters[0]!.draft.split(book.parts[0]![0]!)).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("DM-1, DM-2: npm run demo", () => {
  let api: Pretend;
  beforeEach(async () => {
    api = new Pretend();
    await api.open();
  });
  afterEach(() => api.close());

  it("DM-2: --restart is refused beside other actions, and an unused --fail is said", { timeout: 90_000 }, async () => {
    const demo = (...args: string[]) => api.run("demo", ["--book", "self-help", "--fast", ...args]);
    const written = await demo("--fail", "chapter 1 scene 2");
    expect(written.code, written.out).toBe(0);
    expect(written.out).toContain("Nothing failed");
    const refused = await demo("--approve", "--restart");
    expect(refused.code).not.toBe(0);
    expect(loadState(api.dir("demo", "self-help")).awaiting).toBeDefined();
    const bible = await demo("--bible");
    expect(bible.out).toContain("# Book Bible");
    const bad = await demo("--bogus");
    expect(bad.code).not.toBe(0);
    expect(bad.out).not.toContain("    at ");
    const billed = await api.run("phase0", ["--book", "thriller", "--run", "demo"]);
    expect(billed.code).not.toBe(0);
    expect(billed.out).toContain("kept for npm run demo");
    expect(api.seen).toEqual([]);
  });

  it("DM-2: writes a chapter, approves it and shows samples, without calling the API even in claude mode", { timeout: 90_000 }, async () => {
    const demo = (...args: string[]) => api.run("demo", ["--book", "thriller", "--fast", ...args]);

    const written = await demo();
    expect(written.code, written.out).toBe(0);
    expect(written.out).toContain("DEMO MODE");
    expect(written.out).toContain("Editor suggestions:");
    expect(written.out).toContain("is waiting for your approval");
    expect(written.out).toContain("npm run demo -- --book thriller --approve");

    const approved = await demo("--approve");
    expect(approved.code, approved.out).toBe(0);
    expect(loadState(api.dir("demo", "thriller")).chapters.map((c) => c.number)).toEqual([1]);
    expect(existsSync(join(api.dir("demo", "thriller"), "manuscript.md"))).toBe(true);

    const rewrites = await demo("--rewrites");
    expect(rewrites.out).toContain("Passage:");
    const styles = await demo("--styles");
    for (const style of ["minimal", "lyrical", "conversational", "humorous", "cinematic"]) expect(styles.out).toContain(`--- ${style} ---`);

    expect(api.seen, "nothing was sent to the API").toEqual([]);
  });
});
