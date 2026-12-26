/**
 * Approves the chapter that `npm run phase0 -- --review` left waiting. One billed call: the Memory keeper.
 *
 *   npm run approve -- --book thriller
 *   npm run approve -- --book thriller --run second --choose "1=bible,2=chapter"
 *
 * A conflict with the Book Bible that --choose does not name stays open.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Verdict } from "../src/server/ai/bible.js";
import { approveChapter, loadState, type Chapter, type Choices } from "../src/server/ai/pipeline.js";
import { createLlm } from "../src/server/ai/provider.js";
import { chapterNotes, fixture, openLedger, requireRealAi, RUNS } from "./common.js";

const { values } = parseArgs({
  options: {
    book: { type: "string" },
    run: { type: "string", default: "phase0" },
    choose: { type: "string" },
    cap: { type: "string", default: "25" },
  },
});

const { book, run } = values;
if (!book || !/^[\w-]+$/.test(book)) throw new Error("--book must name a book in the run, such as --book thriller");
if (!/^[\w-]+$/.test(run)) throw new Error("--run may only use letters, numbers, - and _");
const cap = Number(values.cap);
if (!(cap > 0 && cap <= 25)) throw new Error("--cap must be between 0 and 25 dollars, the approved ceiling.");

const choices: Choices = {};
for (const part of values.choose?.split(",") ?? []) {
  const match = /^\s*([1-9]\d*)=(bible|chapter)\s*$/.exec(part);
  if (!match || choices[Number(match[1])]) {
    throw new Error('--choose takes each conflict number once with bible or chapter, such as --choose "1=bible,2=chapter"');
  }
  choices[Number(match[1])] = match[2] as Verdict;
}

requireRealAi();
const dir = join(RUNS, run, book);
if (!existsSync(join(dir, "state.json"))) throw new Error(`There is no book "${book}" in run "${run}".`);
const state = loadState(dir);
const waiting = state.awaiting;
if (!waiting) throw new Error(`No chapter of "${book}" is waiting for approval. Draft one with: npm run phase0 -- --review`);
const unknown = Object.keys(choices).find((n) => Number(n) > waiting.conflicts.length);
if (unknown) throw new Error(`There is no conflict ${unknown}: chapter ${waiting.number} has ${waiting.conflicts.length}.`);

const ledger = openLedger(cap);
let approved: Chapter | undefined;
try {
  approved = await approveChapter(createLlm(ledger, `${run}/${book}`), state, dir, choices);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  // The book is saved before its files are written, so say which of the two failed.
  console.error(
    loadState(dir).awaiting?.number === waiting.number
      ? "The chapter is still waiting and the Book Bible is unchanged, so the same command can be run again."
      : "The chapter is approved, but not every file could be written. state.json holds the approved text.",
  );
  // Not process.exit: ending while connections are closing can crash Node on Windows.
  process.exitCode = 1;
}
if (approved) {
  console.log(chapterNotes(run, book, approved, false));
  // Only the three test books have a fixture to name; others are rerun the way they were started.
  const next = existsSync(join(RUNS, "..", "fixtures", `${book}.json`)) ? `npm run phase0 -- --review --book ${book} --run ${run}` : "run the command that started this book again, with --review";
  const planned = existsSync(join(RUNS, "..", "fixtures", `${book}.json`)) ? fixture(book.toLowerCase()).draftChapters : undefined;
  console.log(
    planned && approved.number >= planned
      ? `  This test book drafts ${planned} chapters. For one more: ${next} --chapters ${approved.number + 1}`
      : `  For the next chapter: ${next}`,
  );
}
console.log(`Spent in total: $${ledger.spent().toFixed(2)} of $${cap}.`);
