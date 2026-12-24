/** Can a reader who sees no labels tell the styles apart? */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listStyles, styleGuide, type Style } from "./loader.js";
import type { Llm } from "./llm.js";
import { isStale, sampleFile } from "./samples.js";
import { StyleMatches } from "./schemas.js";

export interface Guess {
  letter: string;
  /** The style the sample was written in. */
  style: string;
  /** What the judge said. Null when it gave this letter no single answer. */
  guess: string | null;
  correct: boolean;
}

export interface Reading {
  correct: number;
  of: number;
  guesses: Guess[];
}

interface Sample {
  style: Style;
  text: string;
}

const letter = (i: number) => String.fromCharCode(65 + i);

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const lettered = (samples: Sample[]) => samples.map((s, i) => `## Sample ${letter(i)}\n\n${s.text}`).join("\n\n");

/** Each letter is marked on its own. No answer, or a style that does not exist, is wrong. */
function score(order: Sample[], matches: StyleMatches["matches"]): Reading {
  const slugOf = new Map(order.flatMap(({ style }) => [[style.slug, style.slug] as const, [style.label.toLowerCase(), style.slug] as const]));
  const guesses = order.map(({ style }, i) => {
    const given = new Set(
      matches
        .filter((m) => m.letter.trim().replace(/^sample\s+/i, "").toUpperCase() === letter(i))
        .map((m) => slugOf.get(m.style.trim().toLowerCase()) ?? m.style.trim()),
    );
    const guess = given.size === 1 ? [...given][0]! : null;
    return { letter: letter(i), style: style.slug, guess, correct: guess === style.slug };
  });
  return { correct: guesses.filter((g) => g.correct).length, of: order.length, guesses };
}

function missed({ guesses }: Reading): string {
  const wrong = guesses.filter((g) => !g.correct).map((g) => `${g.style} taken for ${g.guess ?? "nothing"}`);
  return wrong.length ? ` Missed: ${wrong.join(", ")}.` : "";
}

/** An earlier sheet may hold someone's guesses, so it moves aside with its answers. */
function keepEarlier(dir: string): void {
  if (!existsSync(join(dir, "blind-test.md"))) return;
  let n = 1;
  while (existsSync(join(dir, `blind-test-${n}.md`)) || existsSync(join(dir, `blind-answers-${n}.md`))) n++;
  for (const name of ["blind-test", "blind-answers"]) {
    if (existsSync(join(dir, `${name}.md`))) renameSync(join(dir, `${name}.md`), join(dir, `${name}-${n}.md`));
  }
}

/** Uses the samples of one genre in `dir`, one for every style, as written by writeSamples. */
export async function blindCheck(llm: Llm, genre: string, dir: string, readings = 3): Promise<Reading[]> {
  const styles = listStyles();
  const names = styles.map((s) => sampleFile({ genre, style: s.slug }));
  const missing = names.filter((name) => !existsSync(join(dir, name)));
  if (missing.length) {
    throw new Error(`The blind test needs a sample in every style. Missing from ${dir}: ${missing.join(", ")}`);
  }
  const stale = styles.filter((s) => isStale(dir, { genre, style: s.slug })).map((s) => sampleFile({ genre, style: s.slug }));
  if (stale.length) {
    throw new Error(`The guidance changed after these samples were written: ${stale.join(", ")}. Write them again first.`);
  }
  const samples: Sample[] = styles.map((style, i) => ({ style, text: readFileSync(join(dir, names[i]!), "utf8").trim() }));
  const guides = styles.map((style) => ({ ...style, ...styleGuide(style.slug) }));
  const system = [
    "The samples you are given all tell the same moment. For each letter, on its own, name the style that fits it best.",
    "A style may be used more than once or not at all. Answer with the letter of the sample and the id of the style.",
    ...guides.map((g) => `## ${g.label} (id: ${g.slug})\n\n${g.system}`),
  ].join("\n\n");
  const files = guides.flatMap((g) => g.files);
  // A fresh order for each reading, so position does not favour a style.
  const orders = Array.from({ length: readings }, () => shuffle(samples));

  // The sheet and its answers follow the first reading. Both are saved before anything is paid for.
  const sheet = orders[0] ?? shuffle(samples);
  keepEarlier(dir);
  writeFileSync(
    join(dir, "blind-test.md"),
    [
      "# Blind style test",
      "Each sample tells the same moment. Judge each on its own and write the style that fits it best. A style may be used more than once or not at all.",
      styles.map((s) => `- ${s.label}`).join("\n"),
      lettered(sheet),
    ].join("\n\n") + "\n",
  );
  const answers = ["# Blind style test: answers", sheet.map((s, i) => `- ${letter(i)}: ${s.style.label}`).join("\n")];
  const saveAnswers = () => writeFileSync(join(dir, "blind-answers.md"), `${answers.join("\n\n")}\n`);
  saveAnswers();

  const results: Reading[] = [];
  for (const [i, order] of orders.entries()) {
    const reply = await llm.json(
      { role: "judge", step: `blind ${genre} reading ${i + 1}`, system, files, blocks: [{ text: lettered(order) }] },
      StyleMatches,
    );
    const result = score(order, reply.matches);
    results.push(result);
    answers.push(`Judge, reading ${i + 1}: ${result.correct} of ${result.of}.${missed(result)}`);
    saveAnswers();
  }
  return results;
}
