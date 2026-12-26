/** US-01: what the Book Bible still says after the author chooses, and who the Writer is told about. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyUpdate, relevantEntries, storySoFar, takeChapterVersion, type Bible } from "../src/server/ai/bible.js";
import { approveChapter, loadState, runBook, type BookInput } from "../src/server/ai/pipeline.js";
import { FakeLlm } from "./fake.js";

const input: BookInput = {
  id: "t",
  idea: "A night count",
  genre: "thriller",
  style: "cinematic",
  answers: {},
  plannedChapters: 6,
  draftChapters: 1,
  wordsPerChapter: 1000,
};

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "folio-bible-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const QUOTE = "Text for chapter 2 scene 1.";

/** Approves chapter 1, then has chapter 2 contradict `entry` and the author keep the chapter's version. */
async function keepChapterVersion(entry: string): Promise<Bible> {
  const llm = new FakeLlm();
  llm.issues = [];
  await runBook(llm, input, dir);
  llm.issues = [{ type: "continuity", severity: "serious", quote: QUOTE, contradicts: entry, problem: "p", replacement: "r" }];
  llm.memory = { newFacts: [], summary: "Later." };
  await runBook(llm, { ...input, draftChapters: 2 }, dir, () => {}, { review: true });
  await approveChapter(llm, loadState(dir), dir, { 1: "chapter" });
  return loadState(dir).bible!;
}

describe("US-01.4: choosing the chapter replaces the Book Bible entry", () => {
  it.each([
    ["a fact copied exactly", "The doctor is dead"],
    ["a fact copied with a final full stop", "The doctor is dead."],
    ["a fact copied with other capitals", "the doctor is dead"],
  ])("US-01.4: %s no longer stands beside the chapter's version", async (_, entry) => {
    const bible = await keepChapterVersion(entry);
    expect(bible.facts).toContain(QUOTE);
    expect(bible.facts).not.toContain("The doctor is dead");
  });

  it("US-01.4: a contradicted chapter summary is not still given to later chapters", async () => {
    const bible = await keepChapterVersion("Things happened.");
    expect(storySoFar(bible)).not.toContain("1. T1: Things happened.");
  });
});

describe("US-01.2: a character the chapter names is described to the Writer", () => {
  it.each(["Bashir", "Jo", "Al Wu"])("US-01.2: %s, who is not the lead", (name) => {
    const person = (n: string, look: string) => ({ name: n, role: "r", voice: "v", look, goal: "g", relationships: "" });
    const bible = { characters: [person("Nasreen", "tired"), person(name, "one glass eye")], places: [], conflicts: [] } as unknown as Bible;
    const chapter = { number: 5, title: "T", purpose: "p", plan: `${name} comes back.`, change: "c" };
    expect(relevantEntries(bible, chapter)).toContain("one glass eye");
  });
});

describe("US-01.2: a note about a character is never dropped", () => {
  const book = () => {
    const person = (name: string) => ({ name, role: "r", voice: "v", look: "l", goal: "g", relationships: "" });
    return {
      characters: [person("Nasreen Qureshi"), person("Omar Qureshi")],
      places: [],
      glossary: [],
      facts: [] as string[],
      timeline: [],
      openThreads: [],
      chapterSummaries: [],
      conflicts: [],
    } as unknown as Bible;
  };
  const record = (bible: Bible, name: string) =>
    applyUpdate(bible, 2, "T", {
      summary: "s",
      newFacts: [],
      timeline: [],
      newCharacters: [],
      newPlaces: [],
      newTerms: [],
      characterNotes: [{ name, note: "lost a tooth" }],
      threadsOpened: [],
      threadsClosed: [],
      conflicts: [],
    });

  it.each(["Nasreen Qureshi", "nasreen"])("US-01.2: %s reaches that character", (name) => {
    const bible = book();
    record(bible, name);
    expect(bible.characters.map((c) => c.relationships)).toEqual(["After chapter 2: lost a tooth", ""]);
    expect(bible.facts).toEqual([]);
  });

  it.each(["Qureshi", "The stranger"])("US-01.2: %s is not guessed at, and is kept as a fact", (name) => {
    const bible = book();
    record(bible, name);
    expect(bible.characters.map((c) => c.relationships)).toEqual(["", ""]);
    expect(bible.facts).toEqual([`After chapter 2, ${name}: lost a tooth`]);
  });

  it("US-01.4: taking the chapter's version says whether an old entry was replaced", () => {
    const bible = { ...book(), facts: ["The doctor is dead"] } as Bible;
    expect(takeChapterVersion(bible, { existing: "The doctor is dead.", incoming: "The doctor lives" })).toBe(true);
    expect(takeChapterVersion(bible, { existing: "The nurse is dead", incoming: "The nurse lives" })).toBe(false);
  });
});
