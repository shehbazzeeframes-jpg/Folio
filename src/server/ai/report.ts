/** What a run cost, worked out from the usage log. Makes no API call. */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Ledger, type UsageRecord } from "./ledger.js";
import type { Role } from "./models.js";
import { loadState } from "./pipeline.js";
import { countWords } from "./text.js";

export interface BookSize {
  id: string;
  chapters: number;
  words: number;
}

/** Scoring is a test of the book, not part of what writing it costs. */
const SCORING: Role = "judge";
const ROLES: Role[] = ["interviewer", "architect", "writer", "editor", "memory", "judge"];

const total = (records: UsageRecord[], field: (r: UsageRecord) => number) => records.reduce((n, r) => n + field(r), 0);
const cost = (records: UsageRecord[]) => total(records, (r) => r.costUsd);
const usd = (value: number) => `$${value.toFixed(4)}`;
const perTenThousand = (value: number, words: number) => (words ? usd((value / words) * 10_000) : "no words yet");

/** Records are logged under "run/book", and scoring under "run/book/score". */
export function costReport(records: UsageRecord[], run: string, sizes: BookSize[], damaged = 0): string {
  const inRun = records.filter((r) => r.run.startsWith(`${run}/`));
  const bookOf = (r: UsageRecord) => r.run.split("/")[1]!;
  // A book that failed on its first call has spending but no saved state.
  const ids = [...new Set([...sizes.map((s) => s.id), ...inRun.map(bookOf)])].sort();

  const row = (name: string, calls: UsageRecord[], chapters: number, words: number) => {
    const writing = calls.filter((r) => r.role !== SCORING);
    const chaptersOnly = writing.filter((r) => r.step.startsWith("chapter "));
    return `| ${[
      name,
      chapters,
      words,
      usd(cost(writing)),
      usd(cost(calls) - cost(writing)),
      usd(cost(calls)),
      perTenThousand(cost(writing), words),
      perTenThousand(cost(chaptersOnly), words),
    ].join(" | ")} |`;
  };

  const books = ids.map((id) => {
    const size = sizes.find((s) => s.id === id);
    const calls = inRun.filter((r) => bookOf(r) === id);
    // Chapters were written but no plan was made: it was copied from another book.
    const reused = calls.some((r) => r.step.startsWith("chapter ")) && !calls.some((r) => r.step === "blueprint");
    return row(reused ? `${id} (plan not paid for here)` : id, calls, size?.chapters ?? 0, size?.words ?? 0);
  });

  const roles = ROLES.flatMap((role) => {
    const calls = inRun.filter((r) => r.role === role);
    if (!calls.length) return [];
    return `| ${[
      role,
      calls.length,
      total(calls, (r) => r.inputTokens),
      total(calls, (r) => r.cacheWriteTokens),
      total(calls, (r) => r.cachedTokens),
      total(calls, (r) => r.outputTokens),
      usd(cost(calls)),
    ].join(" | ")} |`;
  });

  const cutOff = inRun.filter((r) => r.stopReason === "interrupted" || r.stopReason === "in flight");
  const failed = inRun.filter((r) => r.stopReason.startsWith("failed"));
  const fallbacks = inRun.filter((r) => r.fallback);

  return [
    `# Cost of run "${run}"`,
    "",
    `Total: **${usd(cost(inRun))}** over ${inRun.length} calls. Estimates from list prices, not a bill.`,
    "",
    "## By book",
    "",
    "| Book | Chapters | Words | Writing | Scoring | Total | Per 10,000 words, with planning | Per 10,000 words, chapters only |",
    "|---|---|---|---|---|---|---|---|",
    ...books,
    row("All books", inRun, sum(sizes, "chapters"), sum(sizes, "words")),
    "",
    "Cost per 10,000 words leaves scoring out.",
    "",
    "## By role",
    "",
    "| Role | Calls | Input tokens | Cache written | Cache read | Output tokens | Cost |",
    "|---|---|---|---|---|---|---|",
    ...roles,
    "",
    "## Notes",
    "",
    `- Interrupted or unfinished calls, counted at the most they could have cost: ${cutOff.length} (${usd(cost(cutOff))}).`,
    `- Calls that failed before any reply, not billed: ${failed.length}.`,
    `- Calls answered by a fallback model: ${fallbacks.length}.`,
    ...(damaged ? [`- **Unreadable lines in the usage log: ${damaged}. Their cost, if any, is missing here.**`] : []),
    "",
  ].join("\n");
}

function sum(sizes: BookSize[], field: "chapters" | "words"): number {
  return sizes.reduce((n, s) => n + s[field], 0);
}

export function bookSizes(runDir: string): BookSize[] {
  if (!existsSync(runDir)) return [];
  return readdirSync(runDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(runDir, d.name, "state.json")))
    .map((d) => {
      const state = loadState(join(runDir, d.name));
      // A chapter still waiting for approval was written and paid for too.
      const chapters = [...state.chapters, ...(state.awaiting ? [state.awaiting] : [])];
      return { id: d.name, chapters: chapters.length, words: chapters.reduce((n, c) => n + countWords(c.text), 0) };
    });
}

/** Writes cost.md beside the run's books. Returns null when the log has nothing for this run. */
export function writeCostReport(usageFile: string, runDir: string, run: string): string | null {
  const ledger = new Ledger(usageFile, Infinity);
  const records = ledger.all();
  if (!records.some((r) => r.run.startsWith(`${run}/`))) return null;
  const report = costReport(records, run, bookSizes(runDir), ledger.damaged);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, "cost.md"), report);
  return report;
}
