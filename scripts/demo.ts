/**
 * Plays a sample book through the writing pipeline in demo mode. Free: it never calls a paid API,
 * whatever AI_MODE says.
 *
 *   npm run demo -- --book thriller              write the next chapter and leave it for you
 *   npm run demo -- --book thriller --approve    approve it (add --choose "1=chapter" to settle)
 *   npm run demo -- --book thriller --styles     the five style samples
 *   npm run demo -- --book thriller --rewrites   saved rewrites for the latest chapter
 *   npm run demo -- --book thriller --bible      the Book Bible as it stands
 *   npm run demo -- --book thriller --fail "chapter 1 scene 2"    show a failure part way
 *   npm run demo -- --book thriller --restart    forget this demo book and begin again
 *
 * --fast leaves out the pauses. In self-help, --fail names a "section", not a "scene".
 */
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { allEntries, storySoFar } from "../src/server/ai/bible.js";
import { DemoLlm } from "../src/server/ai/demo.js";
import { DEMO_CHAPTERS, DEMO_GENRES, demoInput, isDemoGenre, loadDemoBook } from "../src/server/ai/demobooks.js";
import type { Llm } from "../src/server/ai/llm.js";
import { approveChapter, loadState, runBook, type BookState, type Chapter } from "../src/server/ai/pipeline.js";
import { chapterNotes, parseChoices, RUNS } from "./common.js";

// A wrong argument is answered in one line, without a stack trace.
process.on("uncaughtException", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});

const { values } = parseArgs({
  options: {
    book: { type: "string" },
    approve: { type: "boolean", default: false },
    choose: { type: "string" },
    styles: { type: "boolean", default: false },
    rewrites: { type: "boolean", default: false },
    bible: { type: "boolean", default: false },
    fail: { type: "string" },
    restart: { type: "boolean", default: false },
    fast: { type: "boolean", default: false },
  },
});

const genre = values.book;
if (!genre || !isDemoGenre(genre)) throw new Error(`--book must be one of: ${DEMO_GENRES.join(", ")}`);
if (values.choose && !values.approve) throw new Error("--choose goes with --approve");
if (values.restart && (values.approve || values.styles || values.rewrites || values.bible)) {
  throw new Error("--restart forgets the demo book: use it on its own, not with --approve, --styles, --rewrites or --bible.");
}
const choices = parseChoices(values.choose);

const book = loadDemoBook(genre);
const dir = join(RUNS, "demo", genre);
const command = `npm run demo -- --book ${genre}`;

console.log("DEMO MODE: a saved sample book. Nothing here is written by AI from an idea of yours.\n");

const demo = new DemoLlm({
  sample: genre,
  ...(values.fast ? { delayMs: 0 } : {}),
  ...(values.fail ? { failAt: values.fail } : {}),
});
const headed = new Set<string>();
/** Shows the manuscript as it arrives. */
const shown: Llm = {
  text: async (request) => {
    const part = /^chapter (\d+) (?:scene|section) (\d+)$/.exec(request.step);
    if (part && !headed.has(part[1]!)) {
      headed.add(part[1]!);
      const carried = part[2] === "1" ? "" : " (carrying on from where it stopped)";
      console.log(`\nChapter ${part[1]}. ${book.blueprint.chapters[Number(part[1]) - 1]!.title}${carried}\n`);
    }
    const text = await demo.text({ ...request, onText: (piece) => process.stdout.write(piece) });
    process.stdout.write("\n\n");
    return text;
  },
  json: (request, schema) => demo.json(request, schema),
};

function printSuggestions(chapter: Chapter): void {
  console.log("\nEditor suggestions:");
  for (const issue of chapter.report.issues.filter((i) => !i.contradicts)) {
    const fixed = issue.severity === "serious" && !chapter.unapplied.some((u) => u.quote === issue.quote && u.problem === issue.problem);
    console.log(`  - ${issue.problem} (${fixed ? "fixed" : "left for you"})`);
    console.log(`      was:       ${issue.quote}`);
    console.log(`      suggested: ${issue.replacement || "(delete it)"}`);
  }
}

function printRewrites(state: BookState): void {
  const chapter = state.awaiting ?? state.chapters.at(-1);
  if (!chapter) return console.log(`Write a chapter first: ${command}`);
  console.log(`Saved rewrites for chapter ${chapter.number}:`);
  for (const r of book.chapters[chapter.number - 1]!.rewrites) {
    console.log(`\nPassage:  ${r.passage}`);
    console.log(`Rewrite:  ${r.rewrite}`);
    console.log(`Expand:   ${r.expand}`);
    console.log(`Shorten:  ${r.shorten}`);
    console.log(`Tone (${r.tone.name}):  ${r.tone.text}`);
    console.log(`Custom ("${r.custom.request}"):  ${r.custom.text}`);
  }
}

function printBible(state: BookState): void {
  if (!state.bible) return console.log(`Write a chapter first: ${command}`);
  console.log(`${storySoFar(state.bible)}\n\n${allEntries(state.bible)}`);
  if (state.chapters.length) console.log(`\nSaved in ${join(dir, "bible.json")}`);
}

async function approve(): Promise<void> {
  const state = loadState(dir);
  if (!state.awaiting) throw new Error(`No chapter is waiting for approval. Write one with: ${command}`);
  const chapter = await approveChapter(demo, state, dir, choices);
  console.log(chapterNotes("demo", genre!, chapter, false));
  console.log(`  What the Book Bible now holds: ${command} --bible`);
  console.log(chapter.number < DEMO_CHAPTERS ? `\nFor the next chapter: ${command}` : "\nThat was the last sample chapter.");
}

async function write(): Promise<void> {
  const state = loadState(dir);
  if (!state.awaiting && state.chapters.length === DEMO_CHAPTERS) {
    return console.log(`All ${DEMO_CHAPTERS} sample chapters are approved. To begin again: ${command} --restart`);
  }
  if (!state.blueprint) {
    console.log(`The idea: ${book.idea}\n`);
    for (const q of book.interview) console.log(`${q.question}\n  Suggested: ${q.suggestions.join(" / ")}\n  Answer: ${q.answer}\n`);
  }
  const log = (line: string) => {
    console.log(line);
    if (!line.startsWith("blueprint ready")) return;
    console.log(`\nTitle ideas: ${book.blueprint.titleOptions.join(" / ")}`);
    console.log(`The promise: ${book.blueprint.promise}`);
    console.log(book.blueprint.chapters.map((c) => `  ${c.number}. ${c.title}`).join("\n"));
  };
  const input = { ...demoInput(book), draftChapters: Math.min(state.chapters.length + 1, DEMO_CHAPTERS) };
  const next = await runBook(shown, input, dir, log, { review: true });
  if (next.awaiting) {
    printSuggestions(next.awaiting);
    console.log(`\n${chapterNotes("demo", genre!, next.awaiting, true, `${command} --approve`)}`);
  }
}

if (values.restart && existsSync(dir)) rmSync(dir, { recursive: true, force: true });

try {
  if (values.styles) {
    for (const [style, sample] of Object.entries(book.styleSamples)) console.log(`--- ${style} ---\n${sample}\n`);
  } else if (values.rewrites) printRewrites(loadState(dir));
  else if (values.bible) printBible(loadState(dir));
  else if (values.approve) await approve();
  else await write();
  if (values.fail && !demo.failed) console.log(`\nNothing failed: no step called "${values.fail}" was reached this time.`);
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
