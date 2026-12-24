// Every structured reply from a model is checked against one of these.
// All fields are required: it keeps the JSON schema small and predictable.
import { z } from "zod";

const text = z.string();
const list = z.array(z.string());

export const Topic = z.enum(["reader", "point-of-view", "tone", "characters", "setting", "length", "ending", "other"]);

export const Question = z.object({
  topic: Topic,
  question: text,
  suggestions: list.describe("Three or four short suggested answers"),
});

export const Brief = z.object({
  workingTitle: text,
  premise: text,
  reader: text,
  pointOfView: text,
  tense: text,
  tone: text,
  mustInclude: list,
  avoid: list,
  otherIdeas: list.describe("Ideas of your own the author did not ask for, kept out of the book"),
});

export const Character = z.object({
  name: text,
  role: text,
  voice: text,
  look: text,
  goal: text,
  relationships: text,
});

export const Place = z.object({ name: text, description: text });
export const Term = z.object({ term: text, meaning: text });

export const ChapterPlan = z.object({
  number: z.number(),
  title: text,
  purpose: text,
  plan: text.describe("What happens, or what is taught, in a few sentences"),
  change: text.describe("What is different by the end"),
});

export const Blueprint = z.object({
  titleOptions: list,
  promise: text,
  theme: text,
  characters: z.array(Character).describe("Empty for a book with no characters"),
  places: z.array(Place),
  keyTopics: list,
  timeline: list,
  facts: list.describe("Facts that must stay fixed across the book"),
  glossary: z.array(Term),
  chapters: z.array(ChapterPlan),
});

export const ScenePlan = z.object({
  scenes: z.array(
    z.object({
      goal: text,
      setting: text,
      people: list,
      change: text,
      targetWords: z.number(),
    }),
  ),
});

export const EditorReport = z.object({
  issues: z.array(
    z.object({
      type: z.enum(["continuity", "repetition", "cliche", "style", "factual", "plan", "other"]),
      severity: z.enum(["serious", "minor"]),
      quote: text.describe(
        "The exact passage from the draft, copied character for character, long enough to occur only once. Empty for something the draft leaves out",
      ),
      contradicts: text.describe("The Book Bible entry or chapter summary the passage contradicts, copied exactly. Empty when it contradicts none"),
      problem: text,
      replacement: text.describe("Text to put in place of the quote. Empty to delete it"),
    }),
  ),
});

export const BibleUpdate = z.object({
  summary: text.describe("What happened in this chapter, in 80 to 150 words"),
  newFacts: list,
  newCharacters: z.array(Character),
  characterNotes: z.array(z.object({ name: text, note: text })),
  newPlaces: z.array(Place),
  timeline: list,
  threadsOpened: list,
  threadsClosed: list.describe("Copied exactly from the open threads given"),
  newTerms: z.array(Term),
  conflicts: z.array(z.object({ existing: text, incoming: text })),
});

const Rating = z.object({
  score: z.number().describe("Whole number from 1 to 10"),
  evidence: list.describe("Short quotes or specific places that justify the score"),
});

export const Scorecard = z.object({
  continuity: Rating,
  styleMatch: Rating,
  repetition: Rating.describe("10 means no noticeable repetition"),
  wouldReadOn: Rating,
  biggestProblem: text,
});

export const StyleMatches = z.object({
  matches: z.array(
    z.object({
      letter: text.describe("The letter of the sample"),
      style: text.describe("The id of the style"),
    }),
  ),
});

export type StyleMatches = z.infer<typeof StyleMatches>;
export type Question = z.infer<typeof Question>;
export type Brief = z.infer<typeof Brief>;
export type Blueprint = z.infer<typeof Blueprint>;
export type ChapterPlan = z.infer<typeof ChapterPlan>;
export type ScenePlan = z.infer<typeof ScenePlan>;
export type Scene = ScenePlan["scenes"][number];
export type EditorReport = z.infer<typeof EditorReport>;
export type Issue = EditorReport["issues"][number];
export type BibleUpdate = z.infer<typeof BibleUpdate>;
export type Scorecard = z.infer<typeof Scorecard>;
