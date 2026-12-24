export const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** The last `words` words, starting at a paragraph break where possible. */
export function tail(text: string, words: number): string {
  const paragraphs = text.trim().split(/\n{2,}/);
  const kept: string[] = [];
  let total = 0;
  for (let i = paragraphs.length - 1; i >= 0 && total < words; i--) {
    kept.unshift(paragraphs[i]!);
    total += countWords(paragraphs[i]!);
  }
  return kept.join("\n\n");
}

/** First and last sentence of a chapter, so later ones can avoid repeating them. */
export function edges(text: string): { opening: string; closing: string } {
  const sentences = text.replaceAll("* * *", " ").match(/[^.!?]+[.!?]+["'”’)]*/g)?.map((s) => s.trim()) ?? [text.trim()];
  return { opening: sentences[0] ?? "", closing: sentences.at(-1) ?? "" };
}
