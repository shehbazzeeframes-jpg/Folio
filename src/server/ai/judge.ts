/** A fresh, blind reading of a finished sample. It never sees the Book Bible. */
import { loadSkill, type Choice } from "./loader.js";
import { authorMaterial, type Llm } from "./llm.js";
import { Scorecard, type Brief } from "./schemas.js";

export const AXES = ["continuity", "styleMatch", "repetition", "wouldReadOn"] as const;
export type Axis = (typeof AXES)[number];

export async function judgeOnce(llm: Llm, choice: Choice, brief: Brief, manuscript: string, reading: number): Promise<Scorecard> {
  const skill = loadSkill("judge", choice);
  return llm.json(
    {
      role: "judge",
      step: `reading ${reading}`,
      system: [
        "You are a demanding acquisitions editor reading the opening of a manuscript by an unknown author. You have no stake in it.",
        "Score each of continuity, styleMatch, repetition and wouldReadOn from 1 to 10, with evidence from the text.",
        "Use the whole scale: 5 is competent but forgettable, 7 is publishable with work, 9 is rare. Look for faults before praising.",
        "For wouldReadOn, ask whether you would turn to the next chapter if nobody asked you to.",
        "The genre and style the author asked for follow.",
        skill.system,
      ].join("\n\n"),
      files: skill.files,
      blocks: [{ text: `The brief:\n${authorMaterial(JSON.stringify(brief, null, 2))}` }, { text: manuscript, cache: true }],
    },
    Scorecard,
  );
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
