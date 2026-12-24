/** Counts done in code, to sit beside the model's opinion. */
import { countWords } from "./text.js";

export interface Metrics {
  words: number;
  sentenceWordsMean: number;
  /** Spread of sentence length. Low means a monotonous rhythm. */
  sentenceWordsSpread: number;
  dashesPer1000Words: number;
  notXButY: number;
  stockNames: string[];
  /** Four-word phrases used three or more times. */
  repeatedPhrases: { phrase: string; count: number }[];
  verifyMarks: number;
}

const STOCK_NAMES = ["Elara", "Lyra", "Kael", "Marcus", "Chen", "Sarah", "Thorne", "Voss", "Seraphina", "Blackwood"];
const COMMON = new Set(
  "a an and the of to in on at it its is was were be been i you he she they we his her their my your that this with for as but not had has have would could did do so if then there".split(
    " ",
  ),
);

export function measure(text: string): Metrics {
  const prose = text.replaceAll("* * *", " ");
  const words = countWords(prose);
  const lengths = (prose.match(/[^.!?]+[.!?]+/g) ?? [prose]).map(countWords).filter(Boolean);
  const mean = lengths.reduce((a, b) => a + b, 0) / (lengths.length || 1);
  const spread = Math.sqrt(lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / (lengths.length || 1));

  const notXButY =
    (prose.match(/\bnot (just|only|merely|simply)\b[^.!?]{0,80}\bbut\b/gi)?.length ?? 0) +
    (prose.match(/\b(wasn't|isn't|was not|is not)\b[^.!?]{0,60}[.;,]\s+(it|this|that) (was|is)\b/gi)?.length ?? 0);

  const counts = new Map<string, number>();
  for (const sentence of prose.toLowerCase().replaceAll("’", "'").split(/[.!?\n]+/)) {
    const tokens = sentence.match(/[a-z']+/g) ?? [];
    for (let i = 0; i + 4 <= tokens.length; i++) {
      const gram = tokens.slice(i, i + 4);
      if (gram.filter((t) => !COMMON.has(t)).length < 2) continue;
      const phrase = gram.join(" ");
      counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
    }
  }

  return {
    words,
    sentenceWordsMean: round(mean),
    sentenceWordsSpread: round(spread),
    dashesPer1000Words: round(((prose.match(/—|–| -- /g)?.length ?? 0) * 1000) / (words || 1)),
    notXButY,
    stockNames: STOCK_NAMES.filter((n) => new RegExp(`\\b${n}\\b`).test(prose)),
    repeatedPhrases: [...counts]
      .filter(([, n]) => n >= 3)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([phrase, count]) => ({ phrase, count })),
    verifyMarks: prose.match(/\[Verify this\]/g)?.length ?? 0,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;
