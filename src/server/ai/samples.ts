/** A short passage in a chosen genre and style, to hear how the pairing sounds. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { genreKind, loadSkill, type Choice, type Kind } from "./loader.js";
import type { Llm } from "./llm.js";

/** The same moment for every genre and style of one kind, so only the telling differs. */
const MOMENTS: Record<Kind, string> = {
  fiction:
    "Late evening. Ines comes home and finds an envelope pushed under her door. She knows the handwriting and did not expect to see it again. Her brother Rui, who is at the kitchen table, asks who it is from. She has to decide whether to open it in front of him.",
  nonfiction:
    "The reader has put off one task for three weeks. It is Sunday evening and they have just sat down to face it. Speak to this moment and give them one small first thing to do.",
};

const AT_ONCE = 4;

export const sampleFile = ({ genre, style }: Choice): string => `${genre}__${style}.md`;

function sampleRequest(choice: Choice) {
  return {
    ...loadSkill("write", choice),
    blocks: [
      {
        text: [
          `Write a passage of about 150 words on this moment:\n${MOMENTS[genreKind(choice.genre)]}`,
          "Let the genre decide what it means and the style decide how it is told, including the point of view.",
          "Do not borrow the people, objects or sentences of the sample in the style guidance.",
          "Reply with the manuscript text only: no title, notes or headings.",
        ].join("\n\n"),
      },
    ],
  };
}

/** Changes when the skill files or the wording of the request do. */
function fingerprint(choice: Choice): string {
  const { system, blocks } = sampleRequest(choice);
  return createHash("sha256").update(JSON.stringify([system, blocks])).digest("hex");
}

const stampFile = (dir: string, choice: Choice) => join(dir, sampleFile(choice).replace(/\.md$/, ".made-with"));

/** True when the sample was written from guidance that has changed since. */
export function isStale(dir: string, choice: Choice): boolean {
  const stamp = stampFile(dir, choice);
  return existsSync(stamp) && readFileSync(stamp, "utf8") !== fingerprint(choice);
}

export async function writeSample(llm: Llm, choice: Choice): Promise<string> {
  const text = await llm.text({ role: "writer", step: `sample ${choice.genre} ${choice.style}`, ...sampleRequest(choice) });
  return text.trim();
}

export interface SampleRun {
  /** File names, as are those skipped. */
  written: string[];
  skipped: string[];
  /** "file name: reason" */
  failures: string[];
}

/** Writes each sample to its own file. One that is still current is left alone, so it is not paid for twice. */
export async function writeSamples(llm: Llm, choices: Choice[], dir: string): Promise<SampleRun> {
  mkdirSync(dir, { recursive: true });
  const skipped = new Set<string>();
  // Keyed by file name, so a choice listed twice is bought once.
  const wanted = new Map<string, Choice>();
  for (const choice of choices) {
    const name = sampleFile(choice);
    if (existsSync(join(dir, name)) && !isStale(dir, choice)) skipped.add(name);
    else wanted.set(name, choice);
  }

  const written: string[] = [];
  const failures: string[] = [];
  const queue = wanted.entries();
  const worker = async () => {
    for (const [name, choice] of queue) {
      try {
        const file = join(dir, name);
        // Taken before the call: a skill file saved while it runs must not count as used.
        const stamp = fingerprint(choice);
        const text = await writeSample(llm, choice);
        // Renamed into place: a half-written file would be skipped next time.
        writeFileSync(`${file}.tmp`, `${text}\n`);
        // In this order a stopped run never leaves a sample beside the wrong stamp, or none.
        rmSync(file, { force: true });
        writeFileSync(stampFile(dir, choice), stamp);
        renameSync(`${file}.tmp`, file);
        written.push(name);
      } catch (error) {
        failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return { written: written.sort(), skipped: [...skipped], failures };
}
