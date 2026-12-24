export type Role = "interviewer" | "architect" | "writer" | "editor" | "memory" | "judge";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface RoleSettings {
  model: string;
  effort: Effort;
  /** Output ceiling. Thinking counts against it. */
  maxTokens: number;
}

const DEFAULTS: Record<Role, RoleSettings> = {
  interviewer: { model: "claude-haiku-5-5", effort: "low", maxTokens: 4000 },
  architect: { model: "claude-opus-5-6", effort: "high", maxTokens: 32000 },
  writer: { model: "claude-opus-5-6", effort: "medium", maxTokens: 16000 },
  editor: { model: "claude-opus-5-6", effort: "medium", maxTokens: 16000 },
  memory: { model: "claude-haiku-5-5", effort: "medium", maxTokens: 12000 },
  judge: { model: "claude-opus-5-6", effort: "high", maxTokens: 16000 },
};

/** Model names come from the environment, e.g. BOOK_MODEL_WRITER. */
export function roleSettings(role: Role, env: NodeJS.ProcessEnv = process.env): RoleSettings {
  const base = DEFAULTS[role];
  return { ...base, model: env[`BOOK_MODEL_${role.toUpperCase()}`] || base.model };
}
