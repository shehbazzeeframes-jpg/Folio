/**
 * What a run cost. Reads the usage log; makes no API call and needs no key.
 *
 *   npm run cost -- --run phase0
 */
import { join } from "node:path";
import { parseArgs } from "node:util";
import { writeCostReport } from "../src/server/ai/report.js";
import { RUNS } from "./common.js";

const { values } = parseArgs({ options: { run: { type: "string", default: "phase0" } } });
if (!/^[\w-]+$/.test(values.run)) throw new Error("--run may only use letters, numbers, - and _");

const report = writeCostReport(join(RUNS, "usage.jsonl"), join(RUNS, values.run), values.run);
if (!report) {
  console.error(`No calls are logged for run "${values.run}".`);
  process.exit(1);
}
console.log(report);
