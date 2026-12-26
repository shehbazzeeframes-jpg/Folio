import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { Ledger } from "../src/server/ai/ledger.js";
import { aiMode } from "../src/server/ai/mode.js";
import type { Verdict } from "../src/server/ai/bible.js";
import { chapterFile, type BookInput, type Chapter, type Choices } from "../src/server/ai/pipeline.js";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const RUNS = join(ROOT, "runs");

export function openLedger(capUsd: number): Ledger {
  return new Ledger(join(RUNS, "usage.jsonl"), capUsd);
}

/** .env.local, under whatever the environment already holds. Windows tools may add a byte-order mark. */
function loadEnvLocal(): void {
  const file = join(ROOT, ".env.local");
  if (!existsSync(file)) return;
  for (const [name, value] of Object.entries(parseEnv(readFileSync(file, "utf8").replace(/^\uFEFF/, "")))) {
    process.env[name] ??= value;
  }
}

/** For commands that need the real, billed model. */
export function requireRealAi(): void {
  loadEnvLocal();
  if (aiMode() !== "claude") {
    console.error("Demo mode: this command uses the real, billed AI, so it did nothing. To run it, set AI_MODE=claude and ANTHROPIC_API_KEY in .env.local (see .env.example).");
    process.exit(1);
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if ((!key || key === "your-key-here") && !process.env.ANTHROPIC_AUTH_TOKEN) {
    console.error("No API key. Add ANTHROPIC_API_KEY=... to .env.local (see .env.example).");
    process.exit(1);
  }
}

export function fixture(id: string): BookInput {
  if (!/^[a-z][a-z-]*$/.test(id)) throw new Error(`Not a fixture name: ${id}`);
  return JSON.parse(readFileSync(join(ROOT, "fixtures", `${id}.json`), "utf8")) as BookInput;
}

/** Reads --choose "1=bible,2=chapter". */
export function parseChoices(value: string | undefined): Choices {
  const choices: Choices = {};
  for (const part of value?.split(",") ?? []) {
    const match = /^\s*([1-9]\d*)=(bible|chapter)\s*$/.exec(part);
    if (!match || choices[Number(match[1])]) {
      throw new Error('--choose takes each conflict number once with bible or chapter, such as --choose "1=bible,2=chapter"');
    }
    choices[Number(match[1])] = match[2] as Verdict;
  }
  return choices;
}

/** What the author needs to know about a chapter, waiting for approval or approved. */
export function chapterNotes(
  run: string,
  book: string,
  chapter: Chapter,
  waiting: boolean,
  approveWith = `npm run approve -- --book ${book} --run ${run}`,
): string {
  const lines = [
    `[${book}] Chapter ${chapter.number}, "${chapter.title}", ${waiting ? "is waiting for your approval" : "is approved"}.`,
    `  Read it: ${chapterFile(join(RUNS, run, book), chapter.number)}${waiting ? " (editing this file changes nothing yet)" : ""}`,
  ];
  const where = (quote: string) => (quote ? ` In: "${quote}"` : "");

  chapter.conflicts.forEach((c, i) => {
    const outcome = !c.settled
      ? "open, neither version chosen"
      : c.oldStays
        ? "the chapter version was added, but the old entry could not be matched: the Book Bible still holds both"
        : `settled, the ${c.settled === "bible" ? "Book Bible" : "chapter"} version was kept`;
    lines.push(`  Conflict ${i + 1} with the Book Bible${waiting ? "" : ` (${outcome})`}`);
    lines.push(`    Book Bible: ${c.existing}`);
    lines.push(`    Chapter:    ${c.incoming || "(nothing quoted)"}`);
    if (waiting && !c.quote) lines.push("    Nothing is quoted from the chapter, so it can only be left open.");
    if (waiting && c.quote) {
      lines.push(`    Choosing bible ${c.replacement ? `changes the passage to: ${c.replacement}` : "removes the passage"}`);
    }
  });

  const unfixed = chapter.unapplied.filter((i) => i.type !== "plan");
  if (unfixed.length) {
    lines.push("  Serious problems left for you to fix:");
    for (const issue of unfixed) lines.push(`    - ${issue.problem}${where(issue.quote)}`);
  }
  const departures = chapter.report.issues.filter((i) => i.type === "plan" && !i.contradicts);
  if (departures.length) {
    lines.push("  Where the draft left the chapter plan:");
    for (const issue of departures) {
      const left = chapter.unapplied.some((u) => u.quote === issue.quote && u.problem === issue.problem);
      lines.push(`    - ${issue.problem}${where(issue.quote)} (${left ? "not fixed" : "fixed"})`);
    }
  }

  if (waiting) {
    lines.push("  To approve it (a conflict you do not choose stays open):", `    ${approveWith}`);
    if (chapter.conflicts.length) {
      lines.push('  To settle conflicts as you approve, add --choose with each number and bible or chapter, such as --choose "1=chapter".');
    }
  }
  return lines.join("\n");
}
