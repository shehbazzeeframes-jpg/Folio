/** Idea to chapters. Saves after every paid step, so a rerun does not pay again for finished work. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyUpdate, newBible, type Bible } from "./bible.js";
import { genreKind, type Choice } from "./loader.js";
import type { Llm } from "./llm.js";
import { makeBlueprint, planScenes } from "./roles/architect.js";
import { applyFixes, reviewChapter, type FixResult } from "./roles/editor.js";
import { askQuestion, makeBrief, YOU_DECIDE, type Answer } from "./roles/interviewer.js";
import { readChapter } from "./roles/memory.js";
import { writeScene } from "./roles/writer.js";
import type { BibleUpdate, Blueprint, Brief, EditorReport, ScenePlan } from "./schemas.js";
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
  conflicts: BibleUpdate["conflicts"];
  /** Who wrote it. Becomes "user" or "both" once hand editing exists. */
  author: "ai";
}

export interface BookState {
  choice?: Choice;
  answers: Answer[];
  brief?: Brief;
  blueprint?: Blueprint;
  bible?: Bible;
  chapters: Chapter[];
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

export async function runBook(llm: Llm, input: BookInput, dir: string, log: (line: string) => void = () => {}): Promise<BookState> {
  const choice: Choice = { genre: input.genre, style: input.style };
  const state = loadState(dir);
  state.choice ??= choice;
  const save = () => saveState(dir, state);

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
  const bible = state.bible;

  const plans = state.blueprint.chapters.slice(0, input.draftChapters);
  if (plans.length < input.draftChapters) {
    throw new Error(`The blueprint has ${plans.length} chapters, ${input.draftChapters} were asked for.`);
  }

  for (const chapter of plans) {
    if (state.chapters.some((c) => c.number === chapter.number)) continue;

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
    pending.report ??= await reviewChapter(llm, choice, bible, chapter, before, earlier, draft);
    const report = pending.report;
    save();
    const fixed = applyFixes(draft, report);

    const update = await readChapter(llm, choice, bible, chapter, fixed.text);
    const conflicts = applyUpdate(bible, chapter.number, chapter.title, update);

    state.chapters.push({
      number: chapter.number,
      title: chapter.title,
      draft,
      text: fixed.text,
      report,
      applied: fixed.applied.length,
      unapplied: fixed.unapplied,
      conflicts,
      author: "ai",
    });
    delete state.pending;
    save();
    writeFileSync(join(dir, "manuscript.md"), manuscript(state));
    writeFileSync(join(dir, "bible.json"), JSON.stringify(bible, null, 2));
    log(`chapter ${chapter.number} done: ${countWords(fixed.text)} words, ${fixed.applied.length} fixes, ${conflicts.length} conflicts`);
  }

  writeFileSync(join(dir, "manuscript.md"), manuscript(state));
  return state;
}
