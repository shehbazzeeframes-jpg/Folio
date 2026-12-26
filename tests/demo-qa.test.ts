/** DM-1, DM-2. Independent checks of the sample books and the demo command. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DemoLlm } from "../src/server/ai/demo.js";
import { DEMO_CHAPTERS, DEMO_GENRES, demoInput, loadDemoBook } from "../src/server/ai/demobooks.js";
import { approveChapter, loadState, runBook } from "../src/server/ai/pipeline.js";
import { Pretend } from "./pretend.js";

const count = (text: string, part: string) => text.split(part).length - 1;

describe("DM-2: each sample book plays through all five chapters", () => {
  const cases = DEMO_GENRES.flatMap((genre) => (["bible", "chapter"] as const).map((verdict) => [genre, verdict] as const));

  it.each(cases)("DM-2: %s, settling the planted contradiction with the %s version", async (genre, verdict) => {
    const dir = mkdtempSync(join(tmpdir(), "folio-qa-book-"));
    try {
      const book = loadDemoBook(genre);
      const llm = new DemoLlm({ sample: genre, delayMs: 0 });
      const opened = new Set<string>();
      for (let n = 1; n <= DEMO_CHAPTERS; n++) {
        const state = await runBook(llm, { ...demoInput(book), draftChapters: n }, dir, () => {}, { review: true });
        const waiting = state.awaiting!;
        const saved = book.chapters[n - 1]!;
        expect(waiting.number).toBe(n);
        // One planted contradiction in each book, in chapter 3.
        expect(waiting.conflicts).toHaveLength(n === 3 ? 1 : 0);
        for (const issue of saved.edit.issues) expect(count(waiting.draft, issue.quote), issue.quote).toBe(1);
        // Every serious suggestion that is not the contradiction is placed.
        expect(waiting.unapplied).toEqual([]);

        const chapter = await approveChapter(llm, state, dir, n === 3 ? { 1: verdict } : {});
        // A rewrite can only be offered on a passage the approved chapter still holds.
        for (const r of saved.rewrites) expect(count(chapter.text, r.passage), r.passage).toBe(1);
        for (const thread of saved.memory.threadsOpened) opened.add(thread);
        for (const thread of saved.memory.threadsClosed) expect(opened, thread).toContain(thread);
      }
      const done = loadState(dir);
      expect(done.chapters.map((c) => c.number)).toEqual([1, 2, 3, 4, 5]);
      expect(done.bible!.chapterSummaries).toHaveLength(DEMO_CHAPTERS);
      expect(done.bible!.conflicts).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("DM-1, DM-2: npm run demo in a throwaway copy", () => {
  const api = new Pretend();
  beforeAll(() => api.open());
  afterAll(() => api.close());
  const demo = (genre: string, ...args: string[]) => api.run("demo", ["--book", genre, "--fast", ...args]);
  const chapterOne = (genre: string) => readFileSync(join(api.dir("demo", genre), "chapter-1.md"), "utf8");

  it.each([
    ["thriller", "chapter 1 scene 2"],
    ["self-help", "chapter 1 section 2"],
  ])("DM-2: %s fails at %s and a rerun gives the same chapter as a clean run", { timeout: 60_000 }, async (genre, step) => {
    expect((await demo(genre, "--restart")).code).toBe(0);
    const clean = chapterOne(genre);

    const failed = await demo(genre, "--restart", "--fail", step);
    expect(failed.code).toBe(1);
    expect(failed.out).toContain("made on purpose");
    expect(loadState(api.dir("demo", genre)).awaiting).toBeUndefined();

    expect((await demo(genre)).code).toBe(0);
    expect(chapterOne(genre)).toBe(clean);
    expect(api.seen).toEqual([]);
  });

  it("DM-2: a failure during approval approves nothing, and approving again works", { timeout: 60_000 }, async () => {
    await demo("romance", "--restart");
    expect((await demo("romance", "--approve", "--fail", "chapter 1 memory")).code).toBe(1);
    expect(loadState(api.dir("demo", "romance")).chapters).toEqual([]);
    expect((await demo("romance", "--approve")).code).toBe(0);
    expect(loadState(api.dir("demo", "romance")).chapters).toHaveLength(1);
    expect(api.seen).toEqual([]);
  });

  it("DM-2: bad arguments are refused and save nothing", { timeout: 60_000 }, async () => {
    for (const args of [["--book", "horror"], ["--book", "../x"], ["--book", "thriller", "--bogus"], ["--book", "thriller", "--choose", "1=bible"]]) {
      expect((await api.run("demo", ["--fast", ...args])).code, args.join(" ")).not.toBe(0);
    }
    expect(existsSync(api.dir("demo", "x"))).toBe(false);
    expect(api.seen).toEqual([]);
  });
});
