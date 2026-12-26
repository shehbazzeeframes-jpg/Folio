/** DM-2. Each sample book must hold together when played through the real pipeline. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { allEntries, storySoFar, type Bible } from "../src/server/ai/bible.js";
import { DemoLlm } from "../src/server/ai/demo.js";
import { DEMO_GENRES, demoInput, loadDemoBook, type LoadedDemoBook } from "../src/server/ai/demobooks.js";
import { approveChapter, loadState, runBook, type BookState } from "../src/server/ai/pipeline.js";
import { countWords } from "../src/server/ai/text.js";

const once = (text: string, passage: string) => text.split(passage).length === 2;

describe.each(DEMO_GENRES)("DM-2: the %s sample book", (genre) => {
  let book: LoadedDemoBook;
  let dir: string;
  let state: BookState;
  /** The Book Bible as each chapter was reviewed against it. */
  const before: Bible[] = [];

  beforeAll(async () => {
    book = loadDemoBook(genre);
    dir = mkdtempSync(join(tmpdir(), "folio-demo-"));
    const llm = new DemoLlm({ sample: genre, delayMs: 0 });
    // One chapter at a time, as an author would: draft, then approve.
    for (let n = 1; n <= 5; n++) {
      await runBook(llm, { ...demoInput(book), draftChapters: n }, dir, () => {}, { review: true });
      const drafted = loadState(dir);
      before.push(drafted.bible!);
      await approveChapter(llm, drafted, dir);
    }
    state = loadState(dir);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("DM-2: has an interview, a brief, a blueprint and all five style samples", () => {
    expect(book.genre).toBe(genre);
    expect(new Set(book.interview.map((q) => q.topic)).size, "five different topics").toBe(5);
    for (const q of book.interview) expect(q.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(book.blueprint.titleOptions.length).toBeGreaterThanOrEqual(3);
    expect(book.blueprint.chapters.map((c) => c.number)).toEqual(Array.from({ length: book.plannedChapters }, (_, i) => i + 1));
    expect(book.plannedChapters).toBeGreaterThanOrEqual(8);
    const samples = Object.values(book.styleSamples);
    expect(new Set(samples).size).toBe(5);
    for (const sample of samples) {
      expect(countWords(sample)).toBeGreaterThanOrEqual(100);
      expect(countWords(sample)).toBeLessThanOrEqual(220);
    }
  });

  it("DM-2: five chapters of about 1,500 words are approved, one after another", () => {
    expect(state.chapters.map((c) => c.number)).toEqual([1, 2, 3, 4, 5]);
    for (const chapter of state.chapters) {
      const words = countWords(chapter.text);
      expect(words, `chapter ${chapter.number} has ${words} words`).toBeGreaterThanOrEqual(1300);
      expect(words, `chapter ${chapter.number} has ${words} words`).toBeLessThanOrEqual(1800);
      expect(chapter.title).toBe(book.blueprint.chapters[chapter.number - 1]!.title);
    }
    book.chapters.forEach((c, i) => {
      expect(c.number).toBe(i + 1);
      expect(book.parts[i]!.length, `chapter ${c.number} parts match its plan`).toBe(c.scenePlan.scenes.length);
    });
  });

  it("DM-2: every editor suggestion points at one real passage of its draft", () => {
    state.chapters.forEach((chapter, i) => {
      const { issues } = book.chapters[i]!.edit;
      expect(issues.some((x) => x.severity === "serious"), `chapter ${i + 1} needs a serious suggestion`).toBe(true);
      expect(issues.some((x) => x.severity === "minor"), `chapter ${i + 1} needs a minor suggestion`).toBe(true);
      for (const issue of issues) {
        expect(issue.quote, `chapter ${i + 1}: ${issue.problem}`).not.toBe("");
        expect(once(chapter.draft, issue.quote), `chapter ${i + 1} quote not exactly once: ${issue.quote}`).toBe(true);
      }
      // Every serious fix that is not a contradiction can be made.
      expect(chapter.unapplied, `chapter ${i + 1}`).toEqual([]);
    });
  });

  it("DM-2, US-01.4: at least one saved contradiction, naming a Book Bible entry that exists", () => {
    let found = 0;
    book.chapters.forEach((c, i) => {
      for (const issue of c.edit.issues.filter((x) => x.contradicts)) {
        found++;
        const bible = `${storySoFar(before[i]!)}\n${allEntries(before[i]!)}`;
        expect(bible, `chapter ${i + 1} contradicts an entry that is not there: ${issue.contradicts}`).toContain(issue.contradicts);
      }
      expect(c.memory.conflicts).toEqual([]);
    });
    expect(found).toBeGreaterThanOrEqual(1);
  });

  it("DM-2: the Book Bible grows with each chapter and only closes threads it opened", () => {
    expect(state.bible!.chapterSummaries.map((s) => s.number)).toEqual([1, 2, 3, 4, 5]);
    const open = new Set<string>();
    book.chapters.forEach((c, i) => {
      for (const closed of c.memory.threadsClosed) expect(open.has(closed), `chapter ${i + 1} closes "${closed}"`).toBe(true);
      for (const closed of c.memory.threadsClosed) open.delete(closed);
      for (const thread of c.memory.threadsOpened) open.add(thread);
      const words = countWords(c.memory.summary);
      expect(words).toBeGreaterThanOrEqual(50);
      expect(words).toBeLessThanOrEqual(170);
    });
    // A note must reach a character the book knows.
    const names = [...book.blueprint.characters, ...book.chapters.flatMap((c) => c.memory.newCharacters)].map((c) => c.name);
    for (const c of book.chapters) for (const { name } of c.memory.characterNotes) expect(names).toContain(name);
  });

  it("DM-2: saved rewrites are for passages the approved chapter still holds", () => {
    state.chapters.forEach((chapter, i) => {
      for (const r of book.chapters[i]!.rewrites) {
        expect(once(chapter.text, r.passage), `chapter ${i + 1} passage not exactly once: ${r.passage}`).toBe(true);
        for (const issue of book.chapters[i]!.edit.issues) {
          expect(r.passage.includes(issue.quote) || issue.quote.includes(r.passage), "a rewrite passage overlaps a suggestion").toBe(false);
        }
        const answers = [r.rewrite, r.expand, r.shorten, r.tone.text, r.custom.text];
        expect(new Set([r.passage, ...answers]).size, "each action gives something different").toBe(6);
        expect(countWords(r.expand)).toBeGreaterThan(countWords(r.passage));
        expect(countWords(r.shorten)).toBeLessThan(countWords(r.passage));
      }
    });
  });
});
