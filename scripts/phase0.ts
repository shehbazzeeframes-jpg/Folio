/**
 * Idea to connected chapters, from the command line.
 *
 *   npm run phase0                                  all three books and the style test
 *   npm run phase0 -- --book romance --chapters 1   one book, one chapter
 *   npm run phase0 -- --book all --run second       a fresh run beside the first
 *   npm run phase0 -- --idea "..." --genre thriller --style minimal
 *
 * Rerunning with the same --run resumes and does not pay again for finished work.
 * Ends with the cost report (also: npm run cost).
 */
import { join } from "node:path";
import { parseArgs } from "node:util";
import { AnthropicLlm } from "../src/server/ai/anthropic.js";
import { forEveryBook } from "../src/server/ai/batch.js";
import { loadState, runBook, saveState, type BookInput, type BookState } from "../src/server/ai/pipeline.js";
import { listGenres, listStyles } from "../src/server/ai/loader.js";
import { writeCostReport } from "../src/server/ai/report.js";
import { PRODUCT_NAME } from "../src/config.js";
import { fixture, openLedger, requireKey, RUNS } from "./common.js";

const BOOKS = ["romance", "thriller", "self-help"];
/** Same plot as the thriller, told humorously: does style really work apart from genre? */
const CROSS = { id: "thriller-humorous", from: "thriller", style: "humorous" };

const { values } = parseArgs({
  options: {
    book: { type: "string", default: "all" },
    idea: { type: "string" },
    genre: { type: "string" },
    style: { type: "string" },
    chapters: { type: "string" },
    words: { type: "string" },
    run: { type: "string", default: "phase0" },
    cap: { type: "string", default: "25" },
  },
});

if (!/^[\w-]+$/.test(values.run)) throw new Error("--run may only use letters, numbers, - and _");
const cap = Number(values.cap);
if (!(cap > 0 && cap <= 25)) throw new Error("--cap must be between 0 and 25 dollars, the approved ceiling.");

// Checked before anything is paid for: a book would otherwise fail part way through.
for (const [option, value, known] of [["genre", values.genre, listGenres()], ["style", values.style, listStyles()]] as const) {
  if (value !== undefined && !known.some((k) => k.slug === value)) {
    throw new Error(`--${option} must be one of: ${known.map((k) => k.slug).join(", ")}`);
  }
}

requireKey();
const ledger = openLedger(cap);
const runDir = join(RUNS, values.run);

function customise(input: BookInput): BookInput {
  return {
    ...input,
    ...(values.chapters ? { draftChapters: Number(values.chapters) } : {}),
    ...(values.words ? { wordsPerChapter: Number(values.words) } : {}),
  };
}

async function run(input: BookInput): Promise<BookState> {
  const llm = new AnthropicLlm(ledger, `${values.run}/${input.id}`);
  return runBook(llm, input, join(runDir, input.id), (line) => console.log(`[${input.id}] ${line}`));
}

async function runCross(source: BookState): Promise<BookState> {
  const input: BookInput = { ...fixture(CROSS.from), id: CROSS.id, style: CROSS.style, draftChapters: 1 };
  const dir = join(runDir, CROSS.id);
  if (!loadState(dir).blueprint) {
    saveState(dir, { answers: source.answers, brief: source.brief!, blueprint: source.blueprint!, chapters: [] });
  }
  return run({ ...customise(input), draftChapters: 1 });
}

console.log(`${PRODUCT_NAME} phase 0. Spent so far: $${ledger.spent().toFixed(2)} of $${cap}.`);

const inputs = values.idea
  ? [
      {
        id: "custom",
        idea: values.idea,
        genre: values.genre ?? "thriller",
        style: values.style ?? "cinematic",
        answers: {},
        plannedChapters: 20,
        draftChapters: 5,
        wordsPerChapter: 2000,
      },
    ]
  : (values.book === "all" ? BOOKS : [values.book]).map(fixture);

const { failures } = await forEveryBook(inputs, async (input) => {
  const state = await run(customise(input));
  if (values.book === "all" && input.id === CROSS.from) await runCross(state);
});
for (const failure of failures) console.error(failure);
console.log(writeCostReport(join(RUNS, "usage.jsonl"), runDir, values.run) ?? "No calls were made.");
console.log(`Spent in total: $${ledger.spent().toFixed(2)} of $${cap}. Output in runs/${values.run}/`);
// Not process.exit: ending while connections are closing can crash Node on Windows.
process.exitCode = failures.length ? 1 : 0;
