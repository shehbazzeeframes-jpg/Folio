import { loadSkill, type Choice } from "../loader.js";
import { authorMaterial, type Llm } from "../llm.js";
import { Brief, Question } from "../schemas.js";

export interface Answer {
  question: string;
  answer: string;
}

export const YOU_DECIDE = "You decide";

const transcript = (answers: Answer[]) =>
  answers.length ? answers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join("\n\n") : "Nothing asked yet.";

export async function askQuestion(llm: Llm, choice: Choice, idea: string, answers: Answer[]): Promise<Question> {
  return llm.json(
    {
      role: "interviewer",
      step: `interview question ${answers.length + 1}`,
      system: loadSkill("interview", choice).system,
      blocks: [
        {
          text: [
            "Ask the author the one question that would most improve the book, in plain everyday words.",
            "Cover different ground from the questions already asked. Offer short suggested answers that differ from each other.",
            authorMaterial(`Idea: ${idea}\n\n${transcript(answers)}`),
          ].join("\n\n"),
        },
      ],
    },
    Question,
  );
}

export async function makeBrief(llm: Llm, choice: Choice, idea: string, answers: Answer[]): Promise<Brief> {
  return llm.json(
    {
      role: "interviewer",
      step: "brief",
      system: loadSkill("interview", choice).system,
      blocks: [
        {
          text: [
            `Turn the idea and answers into a clear book brief. Where the author said "${YOU_DECIDE}", choose something fitting.`,
            "Keep what the author said. Put any idea of your own that they did not ask for under otherIdeas.",
            authorMaterial(`Idea: ${idea}\n\n${transcript(answers)}`),
          ].join("\n\n"),
        },
      ],
    },
    Brief,
  );
}
