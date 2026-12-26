import type { Bible } from "../bible.js";
import { loadSkill, type Choice } from "../loader.js";
import type { Llm } from "../llm.js";
import { BibleUpdate, type ChapterPlan } from "../schemas.js";

/** A dispute the author has just ended. */
export interface Settled {
  keep: string;
  drop: string;
}

const lines = <T>(items: T[], line: (item: T) => string) => items.map((item) => `- ${line(item)}`).join("\n");

export async function readChapter(
  llm: Llm,
  choice: Choice,
  bible: Bible,
  chapter: ChapterPlan,
  text: string,
  settled: Settled[] = [],
): Promise<BibleUpdate> {
  const open = bible.conflicts ?? [];
  return llm.json(
    {
      role: "memory",
      step: `chapter ${chapter.number} memory`,
      ...loadSkill("memory", choice),
      blocks: [
        {
          text: [
            `## Current Book Bible\n${JSON.stringify(bible, null, 2)}`,
            ...(open.length
              ? [
                  `## Unsettled\n${lines(open, (c) => `One version: ${c.existing} Other version: ${c.incoming}`)}\nThe author has not decided these. Record nothing that states either version, in facts, character notes, timeline, summary or anywhere else, and do not list them as conflicts again.`,
                ]
              : []),
            ...(settled.length
              ? [
                  `## Settled by the author\n${lines(settled, (s) => `True: ${s.keep} Not true: ${s.drop}`)}\nRecord nothing that states what is not true, and do not list these as conflicts.`,
                ]
              : []),
            `## Approved chapter ${chapter.number}: ${chapter.title}\n${text}`,
            "Record what this chapter adds or changes. Only what the text states or clearly shows. List a conflict when the chapter contradicts an existing entry.",
          ].join("\n\n"),
        },
      ],
    },
    BibleUpdate,
  );
}
