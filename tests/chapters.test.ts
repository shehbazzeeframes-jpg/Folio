/** US-01. Connected chapters: review, approval and contradictions of the Book Bible, with a fake model. */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newBible, storySoFar, takeChapterVersion, type Bible } from "../src/server/ai/bible.js";
import { approveChapter, chapterFile, loadState, runBook, type BookInput } from "../src/server/ai/pipeline.js";
import { applyFixes } from "../src/server/ai/roles/editor.js";
import type { Blueprint, Brief, Issue } from "../src/server/ai/schemas.js";
import { FakeLlm } from "./fake.js";
import { chapterNotes } from "../scripts/common.js";

const input: BookInput = {
  id: "t",
  idea: "A night count",
  genre: "thriller",
  style: "cinematic",
  answers: {},
  plannedChapters: 6,
  draftChapters: 5,
  wordsPerChapter: 1000,
};

let dir: string;
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "folio-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const issue = (over: Partial<Issue>): Issue => ({
  type: "continuity",
  severity: "serious",
  quote: "",
  contradicts: "",
  problem: "p",
  replacement: "NEW",
  ...over,
});

/** Unique in chapter 1's draft. */
const QUOTE = "Text for chapter 1 scene 1.";
const FACT = "The doctor is dead";
const dispute = () => [issue({ quote: QUOTE, contradicts: FACT, replacement: "The doctor lay dead." })];

/** Drafts chapter 1 and leaves it waiting. */
async function drafted(llm: FakeLlm) {
  return runBook(llm, input, dir, () => {}, { review: true });
}

const steps = (llm: FakeLlm) => llm.requests.map((r) => r.step);
const asked = (llm: FakeLlm, step: string) => llm.requests.find((r) => r.step === step)!.blocks.map((b) => b.text).join("\n");
const fixedFacts = (bible: Bible) => storySoFar(bible).split("## Fixed facts\n")[1]!.split("\n\n")[0]!;

const emptyBible = () =>
  newBible(
    { premise: "p", reader: "r", pointOfView: "third", tense: "past" } as Brief,
    {
      theme: "t",
      characters: [
        { name: "Nasreen Qureshi", role: "lead", voice: "dry", look: "green eyes", goal: "sleep", relationships: "" },
        { name: "Bashir Anand", role: "porter", voice: "slow", look: "tall", goal: "rest", relationships: "" },
      ],
      places: [{ name: "Pharmacy", description: "A narrow shop." }],
      timeline: ["Monday night"],
      facts: [FACT],
      glossary: [],
    } as unknown as Blueprint,
    "s",
  );

describe("US-01.1: the chapter is checked against its plan and the Bible", () => {
  it("US-01.1: the Editor gets the chapter plan, the scene plan and every character and place", async () => {
    const llm = new FakeLlm();
    llm.memory = {
      newCharacters: [{ name: "Bashir Anand", role: "porter", voice: "slow", look: "tall", goal: "rest", relationships: "" }],
      newPlaces: [{ name: "Harbour", description: "cold" }],
    };
    await runBook(llm, { ...input, draftChapters: 2 }, dir);

    const edit = asked(llm, "chapter 2 edit");
    expect(edit).toContain("## Plan for chapter 2: T2\nPurpose: p\nPlan: Nasreen works\nChange: c");
    expect(edit).toContain("1. g (Pharmacy). People: Nasreen. Change: c");
    expect(edit).toContain('type "plan"');
    expect(edit).toContain("Bashir Anand (porter)");
    expect(edit).toContain("Harbour: cold");
    // The Writer still gets only who and where the chapter mentions.
    expect(asked(llm, "chapter 2 scene 1")).not.toContain("Bashir Anand");
  });

  it("US-01.1: departures from the plan reach the author at any severity, missing items included", async () => {
    const llm = new FakeLlm();
    llm.issues = [
      issue({ type: "plan", severity: "minor", problem: "no phone call", replacement: "" }),
      issue({ type: "plan", severity: "minor", quote: QUOTE, problem: "too early" }),
      issue({ type: "plan", problem: "no ending", replacement: "" }),
      issue({ type: "style", severity: "minor", quote: QUOTE }),
    ];
    const { awaiting } = await drafted(llm);

    expect(awaiting!.unapplied.map((i) => i.problem)).toEqual(["no phone call", "too early", "no ending"]);
    expect(awaiting!.text).toBe(awaiting!.draft);
  });

  it("US-01.2: a fact recorded after chapter 1 is sent with chapter 5's draft", async () => {
    const llm = new FakeLlm();
    llm.memory = { newFacts: ["Nasreen is left-handed"] };
    await runBook(llm, input, dir);
    expect(asked(llm, "chapter 5 scene 1")).toContain("- Nasreen is left-handed");
    expect(asked(llm, "chapter 5 edit")).toContain("- Nasreen is left-handed");
  });
});

describe("US-01.3: the Bible changes only when a chapter is approved", () => {
  it("US-01.3: a drafted chapter waits, and running again makes no call", async () => {
    const first = new FakeLlm();
    const state = await drafted(first);

    expect(state.chapters).toEqual([]);
    expect(state.awaiting!.number).toBe(1);
    expect(state.bible!.chapterSummaries).toEqual([]);
    expect(steps(first).at(-1)).toBe("chapter 1 edit");
    expect(readFileSync(chapterFile(dir, 1), "utf8")).toContain(state.awaiting!.text);

    const second = new FakeLlm();
    await drafted(second);
    expect(second.requests).toEqual([]);
  });

  it("US-01.3: approval records the summary, facts and threads, with one call", async () => {
    await drafted(new FakeLlm());
    const llm = new FakeLlm();
    const chapter = await approveChapter(llm, loadState(dir), dir);

    expect(steps(llm)).toEqual(["chapter 1 memory"]);
    const state = loadState(dir);
    expect(state.awaiting).toBeUndefined();
    expect(state.chapters).toEqual([chapter]);
    expect(state.bible!.chapterSummaries).toEqual([{ number: 1, title: "T1", summary: "Things happened." }]);
    expect(state.bible!.facts).toContain("The shop shuts at six");
    expect(state.bible!.openThreads).toEqual(["Who signed?"]);
    expect(readFileSync(join(dir, "manuscript.md"), "utf8")).toContain("## 1. T1");
    expect(JSON.parse(readFileSync(join(dir, "bible.json"), "utf8"))).toEqual(state.bible);
  });

  it("US-01.3: a failed Memory keeper call changes nothing, and the retry pays only for itself", async () => {
    await drafted(new FakeLlm());
    const before = readFileSync(join(dir, "state.json"), "utf8");
    const state = loadState(dir);
    const failing = new FakeLlm();
    failing.failAt = "chapter 1 memory";

    await expect(approveChapter(failing, state, dir)).rejects.toThrow("boom");
    expect(state).toEqual(JSON.parse(before));
    expect(readFileSync(join(dir, "state.json"), "utf8")).toBe(before);
    expect(existsSync(join(dir, "bible.json"))).toBe(false);

    const retry = new FakeLlm();
    await approveChapter(retry, state, dir);
    expect(steps(retry)).toEqual(["chapter 1 memory"]);
  });

  it("US-01.3: a later run without review does not approve a chapter left for the author", async () => {
    await drafted(new FakeLlm());
    const llm = new FakeLlm();
    const state = await runBook(llm, input, dir);

    expect(llm.requests).toEqual([]);
    expect(state.awaiting!.number).toBe(1);
    expect(state.chapters).toEqual([]);
    expect(state.bible!.chapterSummaries).toEqual([]);
  });

  it("US-01.3: without review every chapter is approved and conflicts stay open", async () => {
    const llm = new FakeLlm();
    llm.issues = dispute();
    const state = await runBook(llm, { ...input, draftChapters: 1 }, dir);

    expect(state.awaiting).toBeUndefined();
    expect(state.chapters[0]!.conflicts[0]!.settled).toBeUndefined();
    expect(state.bible!.conflicts).toMatchObject([{ chapter: 1, existing: FACT, incoming: QUOTE }]);
  });
});

describe("US-01.4: a contradiction is shown with both versions and never settled for the author", () => {
  it.each(["serious", "minor"] as const)("US-01.4: a %s contradiction is not applied, nor a fix that overlaps it", (severity) => {
    const draft = "Her eyes were green. He sat down. The end came.";
    const result = applyFixes(draft, {
      issues: [
        issue({ type: "cliche", quote: "eyes were green. He sat", replacement: "OVERLAP" }),
        issue({ severity, quote: "Her eyes were green.", contradicts: "- Her eyes are brown", replacement: "Her eyes were brown." }),
        issue({ quote: "The end came.", replacement: "It ended." }),
      ],
    });

    expect(result.text).toBe("Her eyes were green. He sat down. It ended.");
    expect(result.conflicts).toEqual([
      { existing: "Her eyes are brown", incoming: "Her eyes were green.", quote: "Her eyes were green.", replacement: "Her eyes were brown." },
    ]);
    expect(result.unapplied.map((i) => i.replacement)).toEqual(["OVERLAP"]);
  });

  it("US-01.4: choosing the Bible puts the Editor's correction in the chapter", async () => {
    const llm = new FakeLlm();
    llm.issues = dispute();
    llm.memory = { newFacts: [QUOTE], conflicts: [] };
    await drafted(llm);
    const chapter = await approveChapter(llm, loadState(dir), dir, { 1: "bible" });
    const { bible } = loadState(dir);

    expect(chapter.text).toContain("The doctor lay dead.");
    expect(chapter.text).not.toContain(QUOTE);
    expect(asked(llm, "chapter 1 memory")).toContain("The doctor lay dead.");
    expect(chapter.conflicts[0]!.settled).toBe("bible");
    expect(bible!.facts).toEqual([FACT]);
    expect(bible!.conflicts).toEqual([]);
  });

  it("US-01.4: choosing the chapter replaces the Bible entry and leaves the text", async () => {
    const llm = new FakeLlm();
    llm.issues = dispute();
    llm.memory = { newFacts: [FACT] };
    await drafted(llm);
    const chapter = await approveChapter(llm, loadState(dir), dir, { 1: "chapter" });
    const { bible } = loadState(dir);

    expect(chapter.text).toContain(QUOTE);
    expect(bible!.facts).toEqual([QUOTE]);
    expect(bible!.conflicts).toEqual([]);
    expect(asked(llm, "chapter 1 memory")).toContain(`True: ${QUOTE} Not true: ${FACT}`);
  });

  it("US-01.4: an unsettled one is kept out of the fixed facts and shown with both versions", async () => {
    const llm = new FakeLlm();
    llm.issues = dispute();
    llm.memory = {
      newFacts: [QUOTE, "It is June"],
      timeline: [QUOTE],
      characterNotes: [{ name: "Nasreen Qureshi", note: QUOTE }],
    };
    await drafted(llm);
    await approveChapter(llm, loadState(dir), dir);
    const state = loadState(dir);
    const bible = state.bible!;

    expect(asked(llm, "chapter 1 memory")).toContain(`## Unsettled\n- One version: ${FACT} Other version: ${QUOTE}`);
    expect(bible.conflicts).toMatchObject([{ chapter: 1, existing: FACT, incoming: QUOTE }]);
    expect(bible.facts).toEqual([FACT, "It is June"]);
    expect(bible.timeline).toEqual(["Monday"]);
    expect(bible.characters[0]!.relationships).toBe("");
    expect(fixedFacts(bible)).toBe("- It is June");

    llm.issues = [];
    await runBook(llm, { ...input, draftChapters: 2 }, dir);
    const next = asked(llm, "chapter 2 scene 1");
    expect(next).toContain("neither version is decided, and neither may be relied on");
    expect(next).toContain(`Raised in chapter 1. One version: ${FACT} Other version: ${QUOTE}`);
    expect(next).not.toContain(`- ${FACT}`);
  });

  it("US-01.4: the Memory keeper's own conflicts are kept open, or chosen by the number after the Editor's", async () => {
    const found = { existing: FACT, incoming: "The doctor is alive" };
    const llm = new FakeLlm();
    llm.issues = [];
    llm.memory = {
      conflicts: [found],
      newFacts: [found.incoming],
      timeline: [found.incoming],
      characterNotes: [{ name: "Nasreen Qureshi", note: found.incoming }],
    };
    await drafted(llm);
    const open = await approveChapter(llm, loadState(dir), dir);
    let bible = loadState(dir).bible!;

    expect(open.conflicts).toEqual([found]);
    expect(bible.conflicts).toEqual([{ ...found, chapter: 1 }]);
    expect(bible.facts).toEqual([FACT]);
    expect(bible.timeline).toEqual(["Monday"]);
    expect(bible.characters[0]!.relationships).toBe("");

    rmSync(dir, { recursive: true, force: true });
    await drafted(llm);
    const settled = await approveChapter(llm, loadState(dir), dir, { 1: "chapter" });
    bible = loadState(dir).bible!;
    expect(settled.conflicts).toEqual([{ ...found, settled: "chapter" }]);
    expect(bible.facts).toEqual([found.incoming]);
    expect(bible.conflicts).toEqual([]);
  });

  it("US-01.4: a choice that cannot be carried out stops before any call", async () => {
    const llm = new FakeLlm();
    // The passage occurs twice, so there is no telling where the correction goes.
    llm.issues = [issue({ quote: "She counted the boxes twice.", contradicts: FACT })];
    await drafted(llm);
    const calls = llm.requests.length;
    await expect(approveChapter(llm, loadState(dir), dir, { 1: "bible" })).rejects.toThrow("exactly once");
    await expect(approveChapter(llm, loadState(dir), dir, { 0: "bible" })).rejects.toThrow("Not a choice");
    expect(llm.requests).toHaveLength(calls);
    expect(loadState(dir).awaiting).toBeDefined();
  });

  it.each([
    ["the same passage", [issue({ quote: QUOTE, contradicts: FACT }), issue({ quote: QUOTE, contradicts: "Monday" })]],
    ["the same Bible entry", [issue({ quote: QUOTE, contradicts: FACT }), issue({ quote: "Text for chapter 1 scene 2.", contradicts: FACT })]],
  ])("US-01.4: two conflicts sharing %s cannot be answered differently", async (_, issues) => {
    const llm = new FakeLlm();
    llm.issues = issues;
    await drafted(llm);
    const calls = llm.requests.length;
    for (const choices of [{ 1: "bible", 2: "chapter" }, { 1: "chapter", 2: "bible" }, { 1: "bible" }] as const) {
      await expect(approveChapter(llm, loadState(dir), dir, choices)).rejects.toThrow("answer both the same way");
    }
    expect(llm.requests).toHaveLength(calls);
    expect(loadState(dir).awaiting).toBeDefined();
  });

  it("US-01.4: a sloppily quoted contradiction still shields its passage from another fix", () => {
    const result = applyFixes("Her eyes were green. He left.", {
      issues: [
        issue({ quote: "Her eyes were green.\n\n", contradicts: FACT }),
        issue({ type: "cliche", quote: "eyes were green", replacement: "OVERLAP" }),
      ],
    });
    expect(result.text).toBe("Her eyes were green. He left.");
    expect(result.applied).toEqual([]);
  });

  it("US-01.4: two different corrections of one passage are refused, not half made", async () => {
    const llm = new FakeLlm();
    llm.issues = [
      issue({ quote: QUOTE, contradicts: FACT, replacement: "First correction." }),
      issue({ quote: QUOTE, contradicts: "Monday", replacement: "Second correction." }),
    ];
    await drafted(llm);
    const calls = llm.requests.length;
    await expect(approveChapter(llm, loadState(dir), dir, { 1: "bible", 2: "bible" })).rejects.toThrow("different corrections");
    expect(llm.requests).toHaveLength(calls);
    expect(loadState(dir).awaiting).toBeDefined();
  });

  it("US-01.4: the same correction asked for twice is made once", async () => {
    const llm = new FakeLlm();
    const replacement = `${QUOTE} Or so it seemed.`;
    llm.issues = [issue({ quote: QUOTE, contradicts: FACT, replacement }), issue({ quote: `${QUOTE} `, contradicts: "Monday", replacement })];
    await drafted(llm);
    const state = loadState(dir);
    expect(state.awaiting!.conflicts.map((c) => c.quote)).toEqual([QUOTE, QUOTE]);
    const approved = await approveChapter(llm, state, dir, { 1: "bible", 2: "bible" });
    expect(approved.text.split("Or so it seemed.")).toHaveLength(2);
  });

  it.each([
    ["a rewrite then a deletion", [QUOTE, "First correction."], [QUOTE, ""]],
    ["a deletion then a rewrite", [QUOTE, ""], [QUOTE, "First correction."]],
    ["a passage and a part of it", [QUOTE, "Text for chapter 1 scene one."], ["chapter 1 scene 1", "chapter 1 scene one"]],
    ["two overlapping passages", ["Text for chapter 1", "Words for chapter 1"], ["chapter 1 scene 1.", "chapter 1 scene 9."]],
  ])("US-01.4: %s cannot both be corrected", async (_, first, second) => {
    const llm = new FakeLlm();
    llm.issues = [
      issue({ quote: first[0]!, replacement: first[1]!, contradicts: FACT }),
      issue({ quote: second[0]!, replacement: second[1]!, contradicts: "Monday" }),
    ];
    await drafted(llm);
    const calls = llm.requests.length;
    await expect(approveChapter(llm, loadState(dir), dir, { 1: "bible", 2: "bible" })).rejects.toThrow(/Conflicts? /);
    expect(llm.requests).toHaveLength(calls);
    expect(loadState(dir).awaiting).toBeDefined();
  });

  it("US-01.4: a contradiction that quotes nothing cannot be reported as corrected", async () => {
    const llm = new FakeLlm();
    llm.issues = [issue({ type: "plan", quote: "", replacement: "", contradicts: FACT })];
    await drafted(llm);
    await expect(approveChapter(llm, loadState(dir), dir, { 1: "bible" })).rejects.toThrow("nothing to correct");
    expect(chapterNotes("t", "t", loadState(dir).awaiting!, true)).toContain("can only be left open");
  });

  it("US-01.4: when no old entry matches the choice, the author is told both are still held", async () => {
    const llm = new FakeLlm();
    llm.issues = [issue({ quote: QUOTE, contradicts: "Something worded another way" })];
    await drafted(llm);
    const approved = await approveChapter(llm, loadState(dir), dir, { 1: "chapter" });
    expect(approved.conflicts[0]!.oldStays).toBe(true);
    const notes = chapterNotes("t", "t", approved, false);
    expect(notes).toContain("still holds both");
    expect(notes).not.toContain("version was kept");
  });

  it("US-01.4: a number with no conflict behind it approves nothing", async () => {
    await drafted(new FakeLlm());
    const state = loadState(dir);
    await expect(approveChapter(new FakeLlm(), state, dir, { 1: "chapter" })).rejects.toThrow("There is no conflict 1");
    expect(loadState(dir).awaiting).toBeDefined();
    expect(loadState(dir).bible!.chapterSummaries).toEqual([]);
  });
});

describe("US-01.4: entries held in a character or place", () => {
  const took = (existing: string) => {
    const bible = emptyBible();
    takeChapterVersion(bible, { existing, incoming: "Her eyes were brown." });
    return bible;
  };

  it.each(["green eyes", "Look: green eyes"])('US-01.4: "%s" is replaced in the character field', (existing) => {
    const bible = took(existing);
    expect(bible.characters[0]!.look).toBe("Her eyes were brown.");
    expect(bible.facts).toEqual([FACT]);
  });

  it.each(["A narrow shop.", "Pharmacy: A narrow shop."])('US-01.4: "%s" is replaced in the place description', (existing) => {
    const bible = took(existing);
    expect(bible.places[0]!.description).toBe("Her eyes were brown.");
    expect(bible.facts).toEqual([FACT]);
  });

  it("US-01.4: an entry that matches nothing, or two entries, is recorded as a fact and nothing is overwritten", () => {
    const unmatched = took("She has green eyes and a limp");
    expect(unmatched.characters).toEqual(emptyBible().characters);
    expect(unmatched.facts).toEqual([FACT, "Her eyes were brown."]);

    const twins = emptyBible();
    twins.characters[1]!.look = "green eyes";
    takeChapterVersion(twins, { existing: "green eyes", incoming: "Her eyes were brown." });
    expect(twins.characters.map((c) => c.look)).toEqual(["green eyes", "green eyes"]);
    expect(twins.facts).toContain("Her eyes were brown.");
  });

  it("US-01.4: an unsettled character field is held back from the Writer", async () => {
    const llm = new FakeLlm();
    llm.issues = [issue({ quote: QUOTE, contradicts: "Look: tired" })];
    await runBook(llm, { ...input, draftChapters: 1 }, dir);
    llm.issues = [];
    await runBook(llm, { ...input, draftChapters: 2 }, dir);

    const writer = asked(llm, "chapter 2 scene 1");
    expect(writer).toContain("Look: (unsettled, see above)");
    expect(writer).not.toContain("Look: tired Wants");
    expect(writer).toContain(`One version: Look: tired Other version: ${QUOTE}`);
    expect(asked(llm, "chapter 2 plan")).toContain("Look: (unsettled, see above)");
    // The Editor sees it in full, marked.
    expect(asked(llm, "chapter 2 edit")).toContain("Look: tired (unsettled, see above)");
  });
});
