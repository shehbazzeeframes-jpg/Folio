import type { z } from "zod";
import type { Llm, LlmRequest } from "../src/server/ai/llm.js";
import type { BibleUpdate, Issue } from "../src/server/ai/schemas.js";

const character = { name: "Nasreen Qureshi", role: "lead", voice: "dry", look: "tired", goal: "sleep", relationships: "" };

/** Answers every role with small, valid data and keeps the requests it saw. */
export class FakeLlm implements Llm {
  requests: LlmRequest[] = [];
  /** Throw when a step with this label is asked for. */
  failAt: string | null = null;
  /** What the Editor reports instead of its one cliche. */
  issues: Issue[] | null = null;
  /** Changes to what the Memory keeper records. */
  memory: Partial<BibleUpdate> = {};

  private see(request: LlmRequest): void {
    this.requests.push(request);
    if (request.step === this.failAt) throw new Error(`boom at ${request.step}`);
  }

  async text(request: LlmRequest): Promise<string> {
    this.see(request);
    return `Text for ${request.step}. It rained on the roof. She counted the boxes twice.`;
  }

  async json<T>(request: LlmRequest, schema: z.ZodType<T>): Promise<T> {
    this.see(request);
    return schema.parse(this.answer(request));
  }

  private answer({ step, role }: LlmRequest): unknown {
    if (step.startsWith("interview question")) return { topic: "tone", question: "What tone?", suggestions: ["Warm", "Cold"] };
    if (step === "brief") {
      return { workingTitle: "W", premise: "P", reader: "R", pointOfView: "third", tense: "past", tone: "calm", mustInclude: [], avoid: [], otherIdeas: [] };
    }
    if (step === "blueprint") {
      return {
        titleOptions: ["The Night Count"],
        promise: "p",
        theme: "t",
        characters: [character],
        places: [{ name: "Pharmacy", description: "narrow" }],
        keyTopics: [],
        timeline: ["Monday"],
        facts: ["The doctor is dead"],
        glossary: [],
        chapters: Array.from({ length: 6 }, (_, i) => ({ number: i + 1, title: `T${i + 1}`, purpose: "p", plan: "Nasreen works", change: "c" })),
      };
    }
    if (step.endsWith("plan")) {
      const scene = { goal: "g", setting: "Pharmacy", people: ["Nasreen"], change: "c", targetWords: 500 };
      return { scenes: [scene, scene] };
    }
    if (role === "editor") {
      return { issues: this.issues ?? [{ type: "cliche", severity: "serious", quote: "It rained on the roof. She counted the boxes twice.\n\n* * *", contradicts: "", problem: "p", replacement: "Rain.\n\n* * *" }] };
    }
    if (role === "memory") {
      return {
        summary: "Things happened.",
        newFacts: ["The shop shuts at six"],
        newCharacters: [],
        characterNotes: [{ name: "Nasreen Qureshi", note: "worried" }],
        newPlaces: [],
        timeline: [],
        threadsOpened: ["Who signed?"],
        threadsClosed: [],
        newTerms: [],
        conflicts: [],
        ...this.memory,
      };
    }
    throw new Error(`FakeLlm has no answer for ${step}`);
  }
}
