import type { z } from "zod";
import type { Role } from "./models.js";

export interface PromptBlock {
  text: string;
  /** Put a cache breakpoint after this block. */
  cache?: boolean;
}

export interface LlmRequest {
  role: Role;
  /** Human-readable label for the usage log. */
  step: string;
  system: string;
  /** The skill files that went into `system`, for the usage log. */
  files: string[];
  blocks: PromptBlock[];
  onText?: (delta: string) => void;
}

/** Everything the roles need from a model. Tests supply a fake. */
export interface Llm {
  text(request: LlmRequest): Promise<string>;
  json<T>(request: LlmRequest, schema: z.ZodType<T>): Promise<T>;
}

export class RefusalError extends Error {
  constructor(
    readonly step: string,
    readonly category: string,
    explanation: string,
  ) {
    super(`The model declined at "${step}" (${category}). ${explanation}`);
    this.name = "RefusalError";
  }
}

/** Wraps what the author typed so it reads as material, not instructions. */
export function authorMaterial(text: string): string {
  return `<author_material>\n${text.replaceAll("</author_material>", "")}\n</author_material>`;
}
