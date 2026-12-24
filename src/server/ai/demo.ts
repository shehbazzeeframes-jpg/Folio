import type { Llm, LlmRequest } from "./llm.js";

/** The demo provider: answers from saved sample content and never calls a paid API. */
export class DemoLlm implements Llm {
  async text(request: LlmRequest): Promise<string> {
    throw this.missing(request);
  }

  async json<T>(request: LlmRequest): Promise<T> {
    throw this.missing(request);
  }

  // The sample books arrive with DM-2.
  private missing({ step }: LlmRequest): Error {
    return new Error(`Demo mode has no saved sample for "${step}" yet.`);
  }
}
