import { relevantEntries, storySoFar, type Bible } from "../bible.js";
import { loadSkill, type Choice } from "../loader.js";
import type { Llm } from "../llm.js";
import { EditorReport, type ChapterPlan, type Issue } from "../schemas.js";

export async function reviewChapter(
  llm: Llm,
  choice: Choice,
  bible: Bible,
  chapter: ChapterPlan,
  textBefore: string,
  previousEdges: string,
  draft: string,
): Promise<EditorReport> {
  return llm.json(
    {
      role: "editor",
      step: `chapter ${chapter.number} edit`,
      system: loadSkill("edit", choice).system,
      blocks: [
        { text: storySoFar(bible), cache: true },
        {
          text: [
            relevantEntries(bible, chapter),
            `## How earlier chapters opened and closed\n${previousEdges}`,
            `## The text just before this chapter\n${textBefore || "This is the start of the book."}`,
            `## Draft of chapter ${chapter.number}\n${draft}`,
            [
              "Report the problems a reader would notice, using the checks. Mark as serious only what needs fixing before the author sees it.",
              "For each, copy the passage exactly and give a replacement that reads smoothly in its place and matches the style.",
              "An empty list is a fine answer for a clean draft.",
            ].join(" "),
          ].join("\n\n"),
        },
      ],
    },
    EditorReport,
  );
}

export interface FixResult {
  text: string;
  applied: Issue[];
  /** Serious issues whose quote was missing or ambiguous, left for the author. */
  unapplied: Issue[];
}

/** One round of fixes, done in code so nothing outside the quoted passage moves. */
export function applyFixes(draft: string, report: EditorReport): FixResult {
  let text = draft;
  const applied: Issue[] = [];
  const unapplied: Issue[] = [];
  for (const issue of report.issues) {
    if (issue.severity !== "serious") continue;
    const at = issue.quote ? text.indexOf(issue.quote) : -1;
    if (at === -1 || text.indexOf(issue.quote, at + 1) !== -1) {
      unapplied.push(issue);
      continue;
    }
    text = text.slice(0, at) + issue.replacement + text.slice(at + issue.quote.length);
    applied.push(issue);
  }
  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), applied, unapplied };
}
