/**
 * Idea to chapters. Saves after every paid step, so a rerun does not pay again for finished work.
 * A drafted chapter waits in `awaiting` until it is approved; only approved ones reach the Book Bible.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyUpdate, keepOpen, newBible, statementKey, takeChapterVersion, type Bible, type Conflict, type Verdict } from "./bible.js";
import { genreKind, type Choice } from "./loader.js";
import type { Llm } from "./llm.js";
import { makeBlueprint, planScenes } from "./roles/architect.js";
import { applyFixes, replaceOnce, reviewChapter, type FixResult } from "./roles/editor.js";
import { askQuestion, makeBrief, YOU_DECIDE, type Answer } from "./roles/interviewer.js";
import { readChapter, type Settled } from "./roles/memory.js";
import { writeScene } from "./roles/writer.js";
import type { Blueprint, Brief, ChapterPlan, EditorReport, ScenePlan } from "./schemas.js";
import { countWords, edges, tail } from "./text.js";

export interface BookInput extends Choice {
  id: string;
  idea: string;
  /** Answers by topic. Anything else is "You decide". */
  answers: Record<string, string>;
  /** Chapters in the whole plan. */
  plannedChapters: number;
  /** How many of them to draft now. */
  draftChapters: number;
  wordsPerChapter: number;
}

export interface Chapter {
  number: number;
  title: string;
  draft: string;
  text: string;
  report: EditorReport;
  applied: number;
  unapplied: FixResult["unapplied"];
  /**
   * Contradictions of the Book Bible. `settled` is the version the author kept, if they chose.
   * `oldStays` marks a chosen chapter version that was added beside an entry nothing could be matched to.
   */
  conflicts: (Conflict & { settled?: Verdict; oldStays?: boolean })[];
  /** Who wrote it. Becomes "user" or "both" once hand editing exists. */
  author: "ai";
  /** Left for the author by a review run: no other run may approve it. */
  held?: boolean;
}

export interface BookState {
  choice?: Choice;
  answers: Answer[];
  brief?: Brief;
  blueprint?: Blueprint;
  bible?: Bible;
  /** Approved chapters only. */
  chapters: Chapter[];
  /** A drafted, reviewed and fixed chapter the author has not approved yet. */
  awaiting?: Chapter;
  /** A chapter part way through: its plan, scenes and review already paid for. */
  pending?: { number: number; plan: ScenePlan; scenes: string[]; report?: EditorReport };
}

const QUESTIONS = 5;
const RECENT_WORDS = 1200;

export function loadState(dir: string): BookState {
  const file = join(dir, "state.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as BookState) : { answers: [], chapters: [] };
}

export function saveState(dir: string, state: BookState): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "state.json");
  writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2));
  renameSync(`${file}.tmp`, file);
}

export function manuscript(state: BookState): string {
  const title = state.blueprint?.titleOptions[0] ?? "Untitled";
  return [`# ${title}`, ...state.chapters.map((c) => `## ${c.number}. ${c.title}\n\n${c.text}`)].join("\n\n") + "\n";
}

export const chapterFile = (dir: string, number: number) => join(dir, `chapter-${number}.md`);

function writeChapterFile(dir: string, chapter: Chapter): void {
  writeFileSync(chapterFile(dir, chapter.number), `## ${chapter.number}. ${chapter.title}\n\n${chapter.text}\n`);
}

/** The author's choices, by conflict number counting from 1. A conflict not named stays open. */
export type Choices = Record<number, Verdict>;

/**
 * Approves the waiting chapter: the Memory keeper reads its final text, the Bible is updated and the
 * chapter joins `chapters`. Conflicts are numbered as in `awaiting.conflicts`, followed by any the
 * Memory keeper finds. Nothing changes unless the whole approval succeeds.
 */
export async function approveChapter(llm: Llm, state: BookState, dir: string, choices: Choices = {}): Promise<Chapter> {
  const waiting = state.awaiting;
  if (!waiting) throw new Error("No chapter is waiting for approval.");
  const { number, title } = waiting;
  for (const [n, verdict] of Object.entries(choices)) {
    if (!/^[1-9]\d*$/.test(n) || (verdict !== "bible" && verdict !== "chapter")) {
      throw new Error(`Not a choice: ${n}=${verdict}. Use a conflict number and "bible" or "chapter".`);
    }
  }

  // Changed as a copy, so a failed call leaves the book as it was.
  const bible = structuredClone(state.bible!);
  const settled: Settled[] = [];
  // Which entries the chapter's version took the place of, and which conflicts found no entry to replace.
  const replaced = new Set<string>();
  const unmatched = new Set<number>();
  const settle = (conflict: Conflict, verdict: Verdict, n: number) => {
    if (verdict === "chapter") {
      if (!conflict.incoming) throw new Error(`Conflict ${n} quotes nothing from the chapter, so there is no chapter version to keep.`);
      if (takeChapterVersion(bible, conflict)) replaced.add(statementKey(conflict.existing));
      else if (!replaced.has(statementKey(conflict.existing))) unmatched.add(n);
      settled.push({ keep: conflict.incoming, drop: conflict.existing });
    } else {
      settled.push({ keep: conflict.existing, drop: conflict.incoming });
    }
  };

  // What can be refused about the conflicts already shown is refused here, before the call is paid for.
  // Linked ones share a passage or a Book Bible entry: answering only one would settle the other unasked.
  const linked = (a: Conflict, b: Conflict) =>
    statementKey(a.existing) === statementKey(b.existing) ||
    Boolean(a.quote && b.quote && (a.quote.includes(b.quote) || b.quote.includes(a.quote)));
  waiting.conflicts.forEach((a, i) => {
    const j = waiting.conflicts.findIndex((b, k) => k > i && linked(a, b) && choices[k + 1] !== choices[i + 1]);
    if (j !== -1) {
      throw new Error(`Conflicts ${i + 1} and ${j + 1} share a passage or a Book Bible entry: answer both the same way, or leave both open.`);
    }
  });

  let text = waiting.text;
  // An identical correction asked for twice is made once. Any other two that touch one passage are
  // refused: comparing their text cannot show that one covers the other.
  const stuck = (n: number) =>
    new Error(`Conflict ${n}: its passage is not in the chapter exactly once, or another correction changes it, so it cannot be corrected. Choose "chapter" for the conflicts about that passage, or leave them open.`);
  const corrections: { quote: string; replacement: string; n: number; start: number }[] = [];
  for (const [i, { quote, replacement = "" }] of waiting.conflicts.entries()) {
    const n = i + 1;
    if (choices[n] !== "bible") continue;
    if (!quote) throw new Error(`Conflict ${n} quotes nothing from the chapter, so there is nothing to correct. Leave it open.`);
    if (corrections.some((c) => c.quote === quote && c.replacement === replacement)) continue;
    if (replaceOnce(waiting.text, quote, "") === null) throw stuck(n);
    const start = waiting.text.indexOf(quote);
    const other = corrections.find((c) => start < c.start + c.quote.length && c.start < start + quote.length);
    if (other) {
      throw new Error(`Conflicts ${other.n} and ${n} need different corrections to the same passage, so both cannot be made. Choose "chapter" for both, or leave both open.`);
    }
    corrections.push({ quote, replacement, n, start });
  }
  for (const { quote, replacement, n } of corrections) {
    const corrected = replaceOnce(text, quote, replacement);
    if (corrected === null) throw stuck(n);
    text = corrected;
  }

  waiting.conflicts.forEach((conflict, i) => {
    const verdict = choices[i + 1];
    const { quote } = conflict;
    if (verdict !== "bible" && quote && waiting.text.includes(quote) && !text.includes(quote)) {
      throw new Error(`Conflict ${i + 1}: another choice rewrites the same passage. Answer them the same way, or leave both open.`);
    }
    if (verdict) settle(conflict, verdict, i + 1);
    else keepOpen(bible, number, conflict);
  });

  const plan = state.blueprint!.chapters.find((c) => c.number === number)!;
  const update = await readChapter(llm, state.choice!, bible, plan, text, settled);

  const pair = (a: string, b: string) => [statementKey(a), statementKey(b)].sort().join("\n");
  const known = new Set([...waiting.conflicts.map((c) => pair(c.existing, c.incoming)), ...settled.map((s) => pair(s.keep, s.drop))]);
  const found = update.conflicts.filter((c) => !known.has(pair(c.existing, c.incoming)));
  const count = waiting.conflicts.length + found.length;
  const unknown = Object.keys(choices).find((n) => Number(n) > count);
  if (unknown) throw new Error(`There is no conflict ${unknown}: chapter ${number} has ${count}.`);
  found.forEach((conflict, i) => {
    const n = waiting.conflicts.length + i + 1;
    if (choices[n]) settle(conflict, choices[n], n);
  });

  // The version the author turned down must not come back as something new.
  const dropped = new Set(settled.map((s) => statementKey(s.drop)));
  const kept = (line: string) => !dropped.has(statementKey(line));
  applyUpdate(bible, number, title, {
    ...update,
    newFacts: update.newFacts.filter(kept),
    timeline: update.timeline.filter(kept),
    characterNotes: update.characterNotes.filter((c) => kept(c.note)),
    conflicts: found.filter((_, i) => !choices[waiting.conflicts.length + i + 1]),
  });

  const approved: Chapter = {
    ...waiting,
    text,
    conflicts: [...waiting.conflicts, ...found].map((c, i) =>
      choices[i + 1] ? { ...c, settled: choices[i + 1]!, ...(unmatched.has(i + 1) ? { oldStays: true } : {}) } : c,
    ),
  };
  state.bible = bible;
  state.chapters.push(approved);
  delete state.awaiting;
  saveState(dir, state);
  writeChapterFile(dir, approved);
  writeFileSync(join(dir, "manuscript.md"), manuscript(state));
  writeFileSync(join(dir, "bible.json"), JSON.stringify(bible, null, 2));
  return approved;
}

/** Plans, drafts, reviews and fixes one chapter, and leaves it awaiting approval. */
async function draftChapter(
  llm: Llm,
  input: BookInput,
  state: BookState,
  dir: string,
  chapter: ChapterPlan,
  log: (line: string) => void,
  review: boolean,
): Promise<void> {
  const choice: Choice = { genre: input.genre, style: input.style };
  const bible = state.bible!;
  const save = () => saveState(dir, state);
  const before = tail(state.chapters.map((c) => c.text).join("\n\n"), RECENT_WORDS);
  const earlier =
    state.chapters
      .map((c) => {
        const { opening, closing } = edges(c.text);
        return `Chapter ${c.number} opened: ${opening}\nChapter ${c.number} closed: ${closing}`;
      })
      .join("\n") || "No earlier chapters.";

  if (state.pending?.number !== chapter.number) {
    const plan = await planScenes(llm, choice, bible, chapter, earlier, input.wordsPerChapter);
    if (!plan.scenes.length) throw new Error(`No scenes were planned for chapter ${chapter.number}.`);
    state.pending = { number: chapter.number, plan, scenes: [] };
    save();
  }
  const pending = state.pending!;
  const separator = genreKind(input.genre) === "fiction" ? "\n\n* * *\n\n" : "\n\n";

  while (pending.scenes.length < pending.plan.scenes.length) {
    const index = pending.scenes.length;
    const recentText = tail([before, ...pending.scenes].filter(Boolean).join("\n\n"), RECENT_WORDS);
    pending.scenes.push(
      await writeScene(llm, choice, { bible, chapter, plan: pending.plan, index, recentText, previousEdges: earlier }),
    );
    save();
    log(`chapter ${chapter.number}: ${index + 1}/${pending.plan.scenes.length} written`);
  }

  const draft = pending.scenes.join(separator);
  // Reviewed once and fixed once, even if a later step fails and the run is resumed.
  pending.report ??= await reviewChapter(llm, choice, bible, chapter, pending.plan, before, earlier, draft);
  const report = pending.report;
  save();
  const fixed = applyFixes(draft, report);

  state.awaiting = {
    number: chapter.number,
    title: chapter.title,
    draft,
    text: fixed.text,
    report,
    applied: fixed.applied.length,
    unapplied: fixed.unapplied,
    conflicts: fixed.conflicts,
    author: "ai",
    // Saved with the chapter itself, so a run stopped just after cannot leave it for another to approve.
    ...(review ? { held: true } : {}),
  };
  delete state.pending;
  save();
  writeChapterFile(dir, state.awaiting);
}

export interface RunOptions {
  /** Stop with one chapter drafted, for the author to approve. */
  review?: boolean;
}

export async function runBook(
  llm: Llm,
  input: BookInput,
  dir: string,
  log: (line: string) => void = () => {},
  { review = false }: RunOptions = {},
): Promise<BookState> {
  const choice: Choice = { genre: input.genre, style: input.style };
  const state = loadState(dir);
  state.choice ??= choice;
  const save = () => saveState(dir, state);
  const waitingLine = (chapter: Chapter) => `chapter ${chapter.number} is waiting for approval`;

  // A waiting chapter is the author's to approve if this run, or the one that drafted it, asked for review.
  if (state.awaiting && (review || state.awaiting.held)) {
    state.awaiting.held = true;
    save();
    writeChapterFile(dir, state.awaiting);
    log(waitingLine(state.awaiting));
    return state;
  }

  if (!state.brief) {
    while (state.answers.length < QUESTIONS) {
      const q = await askQuestion(llm, choice, input.idea, state.answers);
      state.answers.push({ question: q.question, answer: input.answers[q.topic] ?? YOU_DECIDE });
      save();
    }
    state.brief = await makeBrief(llm, choice, input.idea, state.answers);
    save();
    log("brief ready");
  }

  if (!state.blueprint) {
    state.blueprint = await makeBlueprint(llm, choice, state.brief, input.plannedChapters, input.wordsPerChapter);
    save();
    log(`blueprint ready: ${state.blueprint.chapters.length} chapters`);
  }
  state.bible ??= newBible(state.brief, state.blueprint, `${input.style} style. ${state.brief.tone}`);

  const plans = state.blueprint.chapters.slice(0, input.draftChapters);
  if (plans.length < input.draftChapters) {
    throw new Error(`The blueprint has ${plans.length} chapters, ${input.draftChapters} were asked for.`);
  }

  for (const chapter of plans) {
    if (state.chapters.some((c) => c.number === chapter.number)) continue;

    if (!state.awaiting) await draftChapter(llm, input, state, dir, chapter, log, review);
    if (review) {
      log(waitingLine(state.awaiting!));
      break;
    }
    const done = await approveChapter(llm, state, dir);
    log(`chapter ${done.number} done: ${countWords(done.text)} words, ${done.applied} fixes, ${done.conflicts.length} conflicts`);
  }

  writeFileSync(join(dir, "manuscript.md"), manuscript(state));
  return state;
}
