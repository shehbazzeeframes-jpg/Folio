import { relevantEntries, storySoFar, type Bible } from "../bible.js";
import { genreKind, loadSkill, type Choice } from "../loader.js";
import { authorMaterial, type Llm } from "../llm.js";
import { Blueprint, ScenePlan, type Brief, type ChapterPlan } from "../schemas.js";

export async function makeBlueprint(llm: Llm, choice: Choice, brief: Brief, chapters: number, wordsPerChapter: number): Promise<Blueprint> {
  return llm.json(
    {
      role: "architect",
      step: "blueprint",
      system: loadSkill("blueprint", choice).system,
      blocks: [
        {
          text: [
            `Plan the whole book from this brief: ${chapters} chapters of about ${wordsPerChapter} words each.`,
            "Give five title options, the promise to the reader, the cast or key topics, and a chapter plan where each chapter changes something and differs in shape from its neighbours.",
            "Give people names that fit their age, place and family.",
            authorMaterial(JSON.stringify(brief, null, 2)),
          ].join("\n\n"),
        },
      ],
    },
    Blueprint,
  );
}

export async function planScenes(
  llm: Llm,
  choice: Choice,
  bible: Bible,
  chapter: ChapterPlan,
  previousEdges: string,
  words: number,
): Promise<ScenePlan> {
  const unit = genreKind(choice.genre) === "fiction" ? "scenes" : "sections";
  return llm.json(
    {
      role: "architect",
      step: `chapter ${chapter.number} plan`,
      system: loadSkill("scenePlan", choice).system,
      blocks: [
        { text: storySoFar(bible), cache: true },
        {
          text: [
            relevantEntries(bible, chapter),
            `## How earlier chapters opened and closed\n${previousEdges}`,
            `## Chapter ${chapter.number}: ${chapter.title}\nPurpose: ${chapter.purpose}\nPlan: ${chapter.plan}\nChange: ${chapter.change}`,
            `Break this chapter into two to four ${unit} totalling about ${words} words. Give each a different job.`,
          ].join("\n\n"),
        },
      ],
    },
    ScenePlan,
  );
}
