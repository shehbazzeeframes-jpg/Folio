/**
 * Scores a run: three blind readings per book plus counts done in code.
 *
 *   npm run score -- --run phase0
 */
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { forEveryBook } from "../src/server/ai/batch.js";
import { AXES, judgeOnce, median } from "../src/server/ai/judge.js";
import { measure } from "../src/server/ai/metrics.js";
import { loadState, manuscript } from "../src/server/ai/pipeline.js";
import { createLlm } from "../src/server/ai/provider.js";
import { writeCostReport } from "../src/server/ai/report.js";
import type { Scorecard } from "../src/server/ai/schemas.js";
import { countWords } from "../src/server/ai/text.js";
import { openLedger, requireRealAi, RUNS } from "./common.js";

const READINGS = 3;
const { values } = parseArgs({ options: { run: { type: "string", default: "phase0" }, cap: { type: "string", default: "25" } } });
const cap = Number(values.cap);
if (!(cap > 0 && cap <= 25)) throw new Error("--cap must be between 0 and 25 dollars, the approved ceiling.");

requireRealAi();
const ledger = openLedger(cap);
if (!/^[\w-]+$/.test(values.run)) throw new Error("--run may only use letters, numbers, - and _");
if (values.run.toLowerCase() === "demo") throw new Error('--run "demo" is kept for npm run demo: choose another name.');
const runDir = join(RUNS, values.run);
const books = readdirSync(runDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(runDir, d.name, "state.json")))
  .map((d) => d.name);

// One book failing must not end the process while the others have calls in flight.
const { results: rows, failures } = await forEveryBook(books, async (id) => {
  const state = loadState(join(runDir, id));
  if (!state.chapters.length) return `| ${id} | no chapters | | | | |`;
  const choice = state.choice!;
  const text = manuscript(state);
  const llm = createLlm(ledger, `${values.run}/${id}/score`);

  const readings: Scorecard[] = [];
  for (let i = 1; i <= READINGS; i++) readings.push(await judgeOnce(llm, choice, state.brief!, text, i));

  const metrics = measure(state.chapters.map((c) => c.text).join("\n\n"));
  const words = state.chapters.reduce((n, c) => n + countWords(c.text), 0);
  const scores = Object.fromEntries(AXES.map((a) => [a, median(readings.map((r) => r[a].score))]));
  const summary = {
    scores,
    metrics,
    words,
    conflicts: state.chapters.flatMap((c) => c.conflicts),
    unappliedFixes: state.chapters.flatMap((c) => c.unapplied),
    readings,
  };
  writeFileSync(join(runDir, id, "scores.json"), JSON.stringify(summary, null, 2));
  const cells = [id, ...AXES.map((a) => scores[a]), words];
  return `| ${cells.join(" | ")} |`;
});
for (const failure of failures) console.error(failure);

const table = [
  "| Book | Continuity | Style match | Repetition | Read on | Words |",
  "|---|---|---|---|---|---|",
  ...rows,
  ...failures.map((failure) => `| ${failure.split(":")[0]} | scoring failed | | | | |`),
  "",
  `All API spending so far, scoring included: $${ledger.spent().toFixed(2)}`,
].join("\n");
const costs = writeCostReport(join(RUNS, "usage.jsonl"), runDir, values.run) ?? "";
writeFileSync(join(runDir, "summary.md"), `${table}\n\n${costs}`);
console.log(`${table}\n\n${costs}`);
if (failures.length) process.exitCode = 1;
