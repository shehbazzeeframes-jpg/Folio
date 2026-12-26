/** The demo provider: answers from saved sample content and never calls a paid API. */
import type { z } from "zod";
import { loadDemoBook, type LoadedDemoBook } from "./demobooks.js";
import type { Llm, LlmRequest } from "./llm.js";

export interface DemoOptions {
  /** Which sample book answers: romance, thriller or self-help. */
  sample?: string;
  /** Pause between streamed pieces and before each other answer. */
  delayMs?: number;
  /** A step that fails on purpose, such as "chapter 2 scene 1". */
  failAt?: string;
}

/** A failure the demo was asked to show. */
export class DemoError extends Error {
  constructor(readonly step: string) {
    super(`Demo error, made on purpose: the connection was lost at "${step}". Run it again, without asking for the error, to carry on.`);
    this.name = "DemoError";
  }
}

const DELAY_MS = 30;
/** Words in each streamed piece. */
const PIECE = 4;

const pause = (ms: number) => (ms > 0 ? new Promise<void>((done) => setTimeout(done, ms)) : Promise.resolve());

export class DemoLlm implements Llm {
  private book?: LoadedDemoBook;
  /** Whether the failure asked for has happened. */
  failed = false;

  constructor(private readonly options: DemoOptions = {}) {}

  async text(request: LlmRequest): Promise<string> {
    const answer = this.answer(request);
    if (typeof answer !== "string") throw this.missing(request);
    const pieces = answer.match(new RegExp(`(?:\\S+\\s*){1,${PIECE}}`, "g")) ?? [];
    // A failure part way through leaves the first half on screen, as a lost connection would.
    const stopAt = this.options.failAt === request.step ? Math.ceil(pieces.length / 2) : pieces.length;
    for (const piece of pieces.slice(0, stopAt)) {
      await pause(this.options.delayMs ?? DELAY_MS);
      request.onText?.(piece);
    }
    if (stopAt < pieces.length) throw this.fail(request.step);
    return answer;
  }

  async json<T>(request: LlmRequest, schema: z.ZodType<T>): Promise<T> {
    const answer = this.answer(request);
    await pause((this.options.delayMs ?? DELAY_MS) * 10);
    if (this.options.failAt === request.step) throw this.fail(request.step);
    // Parsed afresh each time, so a caller cannot change the saved copy.
    return schema.parse(structuredClone(answer));
  }

  private fail(step: string): DemoError {
    this.failed = true;
    return new DemoError(step);
  }

  private missing({ step }: LlmRequest): Error {
    return new Error(`Demo mode has no saved sample for "${step}".`);
  }

  private answer(request: LlmRequest): unknown {
    const { step } = request;
    if (!this.options.sample) throw new Error("Demo mode writes no new text: it needs one of its sample books (romance, thriller or self-help).");
    const book = (this.book ??= loadDemoBook(this.options.sample));

    const question = /^interview question (\d+)$/.exec(step);
    if (question) {
      const asked = book.interview[Number(question[1]) - 1];
      if (!asked) throw this.missing(request);
      return { topic: asked.topic, question: asked.question, suggestions: asked.suggestions };
    }
    if (step === "brief") return book.brief;
    if (step === "blueprint") return book.blueprint;

    const style = step.startsWith(`sample ${book.genre} `) ? step.slice(`sample ${book.genre} `.length) : null;
    if (style !== null) {
      if (!Object.hasOwn(book.styleSamples, style)) throw this.missing(request);
      return book.styleSamples[style as keyof typeof book.styleSamples];
    }

    const inChapter = /^chapter (\d+) (plan|edit|memory|(?:scene|section) (\d+))$/.exec(step);
    if (!inChapter) throw this.missing(request);
    const index = Number(inChapter[1]) - 1;
    const chapter = book.chapters[index];
    if (!chapter) throw new Error(`Demo mode has sample chapters 1 to ${book.chapters.length} only.`);
    if (inChapter[2] === "plan") return chapter.scenePlan;
    if (inChapter[2] === "edit") return chapter.edit;
    if (inChapter[2] === "memory") return chapter.memory;
    const part = book.parts[index]![Number(inChapter[3]) - 1];
    if (!part) throw this.missing(request);
    return part;
  }
}
