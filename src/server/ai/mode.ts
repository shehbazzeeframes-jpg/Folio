/** Which provider answers AI calls. `demo` is the default and is never billed. */
export type AiMode = "demo" | "claude";

export function aiMode(value = process.env.AI_MODE): AiMode {
  if (!value || value === "demo") return "demo";
  if (value === "claude") return "claude";
  // A typing mistake must not be read as either mode.
  throw new Error(`AI_MODE must be "demo" or "claude", not "${value}"`);
}
