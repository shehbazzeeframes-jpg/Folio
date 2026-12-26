/**
 * The sample books of demo mode: original books written during development, not by the writing
 * engine. They live in ai/demo/<genre>/ as book.json and chapter-N.md.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { BookInput } from "./pipeline.js";
import { BibleUpdate, Blueprint, Brief, EditorReport, Question, ScenePlan } from "./schemas.js";

export const DEMO_GENRES = ["romance", "thriller", "self-help"] as const;
export type DemoGenre = (typeof DEMO_GENRES)[number];
export const DEMO_CHAPTERS = 5;
/** Between the scenes (or sections) of a chapter file, on a line of its own. */
export const PART_BREAK = "<!-- next -->";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "ai", "demo");

const text = z.string().min(1);

/** A saved answer to each action on one passage of an approved chapter. */
const Rewrite = z.object({
  passage: text,
  rewrite: text,
  expand: text,
  shorten: text,
  tone: z.object({ name: text, text }),
  custom: z.object({ request: text, text }),
});

export const DemoBook = z.object({
  genre: z.enum(DEMO_GENRES),
  /** The style the chapters are written in. */
  style: text,
  idea: text,
  wordsPerChapter: z.number(),
  plannedChapters: z.number(),
  interview: z.array(Question.extend({ answer: text })).length(5),
  brief: Brief,
  blueprint: Blueprint,
  /** The same moment from this book, told in every style. */
  styleSamples: z.object({ minimal: text, lyrical: text, conversational: text, humorous: text, cinematic: text }),
  chapters: z
    .array(z.object({ number: z.number(), scenePlan: ScenePlan, edit: EditorReport, memory: BibleUpdate, rewrites: z.array(Rewrite).min(1) }))
    .length(DEMO_CHAPTERS),
});

export type DemoBook = z.infer<typeof DemoBook>;
export type LoadedDemoBook = DemoBook & {
  /** For each chapter, its scenes or sections as drafted. */
  parts: string[][];
};

const read = (path: string) => readFileSync(path, "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");

export function isDemoGenre(genre: string): genre is DemoGenre {
  return (DEMO_GENRES as readonly string[]).includes(genre);
}

export function loadDemoBook(genre: string): LoadedDemoBook {
  if (!isDemoGenre(genre)) throw new Error(`Demo mode has sample books for ${DEMO_GENRES.join(", ")} only, not "${genre}".`);
  const file = join(DIR, genre, "book.json");
  if (!existsSync(file)) throw new Error(`Sample book not found: ai/demo/${genre}/book.json`);
  const parsed = DemoBook.safeParse(JSON.parse(read(file)));
  if (!parsed.success) throw new Error(`ai/demo/${genre}/book.json: ${z.prettifyError(parsed.error)}`);
  const parts = parsed.data.chapters.map((_, i) =>
    read(join(DIR, genre, `chapter-${i + 1}.md`))
      .split(new RegExp(`^${PART_BREAK}$`, "m"))
      .map((part) => part.trim()),
  );
  return { ...parsed.data, parts };
}

/** What the pipeline needs to play a sample book from its idea to its last saved chapter. */
export function demoInput(book: DemoBook): BookInput {
  return {
    id: book.genre,
    idea: book.idea,
    genre: book.genre,
    style: book.style,
    answers: Object.fromEntries(book.interview.map((q) => [q.topic, q.answer])),
    plannedChapters: book.plannedChapters,
    draftChapters: DEMO_CHAPTERS,
    wordsPerChapter: book.wordsPerChapter,
  };
}
