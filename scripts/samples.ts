/**
 * Short writing samples for any genre in any style, and the blind style check.
 *
 *   npm run samples -- --list                          what is available (free)
 *   npm run samples                                    every genre in every style
 *   npm run samples -- --genre fantasy --style minimal
 *   npm run samples -- --check thriller                can a blind reader tell the styles apart?
 *
 * Samples land in runs/samples/<genre>/. One already there is not written or paid for again,
 * unless its genre or style guidance has changed since. An earlier blind test is kept, numbered.
 */
import { join } from "node:path";
import { parseArgs } from "node:util";
import { median } from "../src/server/ai/judge.js";
import { listGenres, listStyles } from "../src/server/ai/loader.js";
import { createLlm } from "../src/server/ai/provider.js";
import { writeSamples } from "../src/server/ai/samples.js";
import { blindCheck } from "../src/server/ai/stylecheck.js";
import { openLedger, requireRealAi, RUNS } from "./common.js";

const { values } = parseArgs({
  options: {
    list: { type: "boolean", default: false },
    genre: { type: "string" },
    style: { type: "string" },
    check: { type: "string" },
    run: { type: "string", default: "samples" },
    cap: { type: "string", default: "25" },
  },
});

if (!/^[\w-]+$/.test(values.run)) throw new Error("--run may only use letters, numbers, - and _");
if (values.run.toLowerCase() === "demo") throw new Error('--run "demo" is kept for npm run demo: choose another name.');
const cap = Number(values.cap);
if (!(cap > 0 && cap <= 25)) throw new Error("--cap must be between 0 and 25 dollars, the approved ceiling.");

const genres = listGenres().map((g) => g.slug);
const styles = listStyles().map((s) => s.slug);
// Checked before anything is paid for.
for (const [option, value, known] of [["genre", values.genre, genres], ["style", values.style, styles], ["check", values.check, genres]] as const) {
  if (value !== undefined && !known.includes(value)) throw new Error(`--${option} must be one of: ${known.join(", ")}`);
}

if (values.list) {
  console.log(`Genres: ${genres.join(", ")}\nStyles: ${styles.join(", ")}`);
} else {
  requireRealAi();
  const ledger = openLedger(cap);
  const runDir = join(RUNS, values.run);
  const llm = (book: string) => createLlm(ledger, `${values.run}/${book}`);

  if (values.check) {
    const readings = await blindCheck(llm(values.check), values.check, join(runDir, values.check));
    for (const [i, reading] of readings.entries()) console.log(`Reading ${i + 1}: ${reading.correct} of ${reading.of}`);
    console.log(`Middle score: ${median(readings.map((r) => r.correct))} of ${readings[0]!.of} (target: 4 in every 5).`);
    console.log(`Try it yourself: open only runs/${values.run}/${values.check}/blind-test.md (other files there give the answers away).`);
  } else {
    // One genre at a time, so the spending cap is never holding more than a few calls at once.
    for (const genre of values.genre ? [values.genre] : genres) {
      const pairs = (values.style ? [values.style] : styles).map((style) => ({ genre, style }));
      const { written, skipped, failures } = await writeSamples(llm(genre), pairs, join(runDir, genre));
      console.log(`${genre}: ${written.length} written, ${skipped.length} already there, ${failures.length} failed`);
      for (const failure of failures) console.error(`  ${failure}`);
      if (failures.length) process.exitCode = 1;
    }
  }
  console.log(`Spent in total: $${ledger.spent().toFixed(2)} of $${cap}.`);
}
