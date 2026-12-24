/**
 * Scores a run: three blind readings per book plus counts done in code.
 *
 *   npm run score -- --run phase0
 */
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { AnthropicLlm } from "../src/server/ai/anthropic.js";
import { AXES, judgeOnce, median } from "../src/server/ai/judge.js";
import { measure } from "../src/server/ai/metrics.js";
import { loadState, manuscript } from "../src/server/ai/pipeline.js";
import type { Scorecard } from "../src/server/ai/schemas.js";
import { countWords } from "../src/server/ai/text.js";
import { openLedger, requireKey, RUNS } from "./common.js";

const READINGS = 3;
const { values } = parseArgs({ options: { run: { type: "string", default: "phase0" }, cap: { type: "string", default: "25" } } });
const cap = Number(values.cap);
if (!(cap > 0 && cap <= 25)) throw new Error("--cap must be between 0 and 25 dollars, the approved ceiling.");

requireKey();
const ledger = openLedger(cap);
const runDir = join(RUNS, values.run);
const books = readdirSync(runDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(runDir, d.name, "state.json")))
  .map((d) => d.name);

const perTenThousand = (cost: number, words: number) => (cost / words) * 10_000;

const rows = await Promise.all(
  books.map(async (id) => {
    const state = loadState(join(runDir, id));
    if (!state.chapters.length) return `| ${id} | no chapters | | | | | | |`;
    const choice = state.choice!;
    const text = manuscript(state);
    const llm = new AnthropicLlm(ledger, `${values.run}/${id}/score`);

    const readings: Scorecard[] = [];
    for (let i = 1; i <= READINGS; i++) readings.push(await judgeOnce(llm, choice, state.brief!, text, i));

    const metrics = measure(state.chapters.map((c) => c.text).join("\n\n"));
    const calls = ledger.all(`${values.run}/${id}`);
    const cost = calls.reduce((n, c) => n + c.costUsd, 0);
    const chapterCost = calls.filter((c) => c.step.startsWith("chapter ")).reduce((n, c) => n + c.costUsd, 0);
    const words = state.chapters.reduce((n, c) => n + countWords(c.text), 0);
    const scores = Object.fromEntries(AXES.map((a) => [a, median(readings.map((r) => r[a].score))]));
    const summary = {
      scores,
      metrics,
      words,
      costUsd: cost,
      costPer10kWords: perTenThousand(cost, words),
      chapterCostPer10kWords: perTenThousand(chapterCost, words),
      fallbacks: calls.filter((c) => c.fallback).length,
      conflicts: state.chapters.flatMap((c) => c.conflicts),
      unappliedFixes: state.chapters.flatMap((c) => c.unapplied),
      readings,
    };
    writeFileSync(join(runDir, id, "scores.json"), JSON.stringify(summary, null, 2));
    const cells = [
      id,
      ...AXES.map((a) => scores[a]),
      words,
      `$${summary.costPer10kWords.toFixed(2)}`,
      `$${summary.chapterCostPer10kWords.toFixed(2)}`,
    ];
    return `| ${cells.join(" | ")} |`;
  }),
);

const table = [
  "| Book | Continuity | Style match | Repetition | Read on | Words | Cost per 10k words, with planning | Chapters only |",
  "|---|---|---|---|---|---|---|---|",
  ...rows,
  "",
  `All API spending so far, scoring included: $${ledger.spent().toFixed(2)}`,
].join("\n");
writeFileSync(join(runDir, "summary.md"), table + "\n");
console.log(table);
