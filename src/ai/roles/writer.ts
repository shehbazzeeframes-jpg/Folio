import { relevantEntries, storySoFar, type Bible } from "../bible.js";
import { genreKind, loadSkill, type Choice } from "../loader.js";
import type { Llm } from "../llm.js";
import type { ChapterPlan, Scene, ScenePlan } from "../schemas.js";

export interface SceneRequest {
  bible: Bible;
  chapter: ChapterPlan;
  plan: ScenePlan;
  index: number;
  /** The last 1,000 to 1,500 words of the manuscript. */
  recentText: string;
  previousEdges: string;
  onText?: (delta: string) => void;
}

const describe = (s: Scene, i: number) => `${i + 1}. ${s.goal} (${s.setting}). Change: ${s.change}`;

export async function writeScene(llm: Llm, choice: Choice, request: SceneRequest): Promise<string> {
  const { bible, chapter, plan, index, recentText, previousEdges, onText } = request;
  const scene = plan.scenes[index]!;
  const unit = genreKind(choice.genre) === "fiction" ? "scene" : "section";
  const text = await llm.text({
    role: "writer",
    step: `chapter ${chapter.number} ${unit} ${index + 1}`,
    system: loadSkill("write", choice).system,
    blocks: [
      { text: storySoFar(bible), cache: true },
      {
        text: [
          relevantEntries(bible, chapter, scene),
          `## How earlier chapters opened and closed\n${previousEdges}`,
          `## The text so far (most recent part)\n${recentText || "This is the start of the book."}`,
          `## Chapter ${chapter.number}: ${chapter.title}\n${chapter.plan}\n\n${plan.scenes.map(describe).join("\n")}`,
          [
            `Write ${unit} ${index + 1} of ${plan.scenes.length}, about ${scene.targetWords} words, continuing straight from the text so far.`,
            `Goal: ${scene.goal}. Setting: ${scene.setting}. By the end: ${scene.change}.`,
            "Reply with the manuscript text only: no chapter title, no notes, no headings unless the craft guidance calls for one.",
          ].join("\n"),
        ].join("\n\n"),
      },
    ],
    ...(onText ? { onText } : {}),
  });
  return text.trim();
}
