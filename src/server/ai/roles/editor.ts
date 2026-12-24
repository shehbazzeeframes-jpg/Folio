import { allEntries, storySoFar, type Bible, type Conflict } from "../bible.js";
import { loadSkill, type Choice } from "../loader.js";
import type { Llm } from "../llm.js";
import { EditorReport, type ChapterPlan, type Issue, type ScenePlan } from "../schemas.js";

export async function reviewChapter(
  llm: Llm,
  choice: Choice,
  bible: Bible,
  chapter: ChapterPlan,
  plan: ScenePlan,
  textBefore: string,
  previousEdges: string,
  draft: string,
): Promise<EditorReport> {
  const scenes = plan.scenes.map((s, i) => `${i + 1}. ${s.goal} (${s.setting}). People: ${s.people.join(", ")}. Change: ${s.change}`);
  return llm.json(
    {
      role: "editor",
      step: `chapter ${chapter.number} edit`,
      ...loadSkill("edit", choice),
      blocks: [
        { text: storySoFar(bible), cache: true },
        {
          text: [
            allEntries(bible),
            `## Plan for chapter ${chapter.number}: ${chapter.title}\nPurpose: ${chapter.purpose}\nPlan: ${chapter.plan}\nChange: ${chapter.change}`,
            `## Scene plan\n${scenes.join("\n")}`,
            `## How earlier chapters opened and closed\n${previousEdges}`,
            `## The text just before this chapter\n${textBefore || "This is the start of the book."}`,
            `## Draft of chapter ${chapter.number}\n${draft}`,
            [
              "Report the problems a reader would notice, using the checks. Mark as serious only what needs fixing before the author sees it.",
              "For each, copy the passage exactly and give a replacement that reads smoothly in its place and matches the style.",
              "Report every passage that contradicts a Book Bible entry or a chapter summary: copy that entry exactly into contradicts, and give as replacement the passage rewritten to agree with it. The author decides which version is right. Leave contradicts empty for every other problem.",
              'Compare the draft with the chapter plan and the scene plan, and report as type "plan" anything it leaves out or does differently. For something left out, quote the passage it should follow and give that passage again with the missing part added; leave both empty only if there is no such place.',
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
  /** For the author: serious issues that could not be placed, and departures from the plan of any size. */
  unapplied: Issue[];
  /** Contradictions of the Book Bible. Never applied here. */
  conflicts: Conflict[];
}

/** Collapses the gaps a deleted passage can leave. */
const tidy = (text: string) => text.replace(/\n{3,}/g, "\n\n").trim();

/** The text with the passage replaced, or null unless the passage is there exactly once. */
export function replaceOnce(text: string, passage: string, replacement: string): string | null {
  const found = text.includes(passage) ? passage : tidy(passage);
  const at = found ? text.indexOf(found) : -1;
  if (at === -1 || text.indexOf(found, at + 1) !== -1) return null;
  return tidy(text.slice(0, at) + replacement + text.slice(at + found.length));
}

/** Whether any occurrence of `passage` shares characters with the one occurrence of `quote`. */
function overlaps(text: string, quote: string, passage: string): boolean {
  const start = text.indexOf(quote);
  for (let at = text.indexOf(passage); at !== -1; at = text.indexOf(passage, at + 1)) {
    if (at < start + quote.length && start < at + passage.length) return true;
  }
  return false;
}

/** The entry an issue says the passage contradicts, without a copied list bullet. */
const contradicted = (issue: Issue) => (issue.contradicts ?? "").trim().replace(/^- /, "");

/** One round of fixes, done in code so nothing outside the quoted passage moves. */
export function applyFixes(draft: string, report: EditorReport): FixResult {
  let text = draft;
  const applied: Issue[] = [];
  const unapplied: Issue[] = [];
  const conflicts: Conflict[] = [];
  const disputed = report.issues.filter((i) => contradicted(i) && i.quote).map((i) => tidy(i.quote));

  for (const issue of report.issues) {
    const existing = contradicted(issue);
    if (existing) {
      const quote = tidy(issue.quote);
      conflicts.push({ existing, incoming: quote, quote, replacement: issue.replacement });
      continue;
    }
    if (issue.severity !== "serious") {
      if (issue.type === "plan") unapplied.push(issue);
      continue;
    }
    const next = issue.quote && text.includes(issue.quote) ? replaceOnce(text, issue.quote, issue.replacement) : null;
    // A fix that touches a disputed passage would settle the dispute on the quiet.
    if (next === null || disputed.some((passage) => overlaps(text, issue.quote, passage))) {
      unapplied.push(issue);
      continue;
    }
    text = next;
    applied.push(issue);
  }
  return { text: tidy(text), applied, unapplied, conflicts };
}
