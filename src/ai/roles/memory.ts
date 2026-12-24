import type { Bible } from "../bible.js";
import { loadSkill, type Choice } from "../loader.js";
import type { Llm } from "../llm.js";
import { BibleUpdate, type ChapterPlan } from "../schemas.js";

export async function readChapter(llm: Llm, choice: Choice, bible: Bible, chapter: ChapterPlan, text: string): Promise<BibleUpdate> {
  return llm.json(
    {
      role: "memory",
      step: `chapter ${chapter.number} memory`,
      system: loadSkill("memory", choice).system,
      blocks: [
        {
          text: [
            `## Current Book Bible\n${JSON.stringify(bible, null, 2)}`,
            `## Approved chapter ${chapter.number}: ${chapter.title}\n${text}`,
            "Record what this chapter adds or changes. Only what the text states or clearly shows. List a conflict when the chapter contradicts an existing entry.",
          ].join("\n\n"),
        },
      ],
    },
    BibleUpdate,
  );
}
