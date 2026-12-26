/** Long-term memory for one book. */
import type { BibleUpdate, Blueprint, Brief, ChapterPlan, Scene } from "./schemas.js";

/** Two versions of one thing. Only the author decides between them. */
export interface Conflict {
  /** What the Book Bible says. */
  existing: string;
  /** What the chapter says instead. */
  incoming: string;
  /** The passage and the Editor's correction of it. The Memory keeper gives neither. */
  quote?: string;
  replacement?: string;
}

/** Which version the author kept. */
export type Verdict = "bible" | "chapter";

export interface Bible {
  premise: string;
  theme: string;
  reader: string;
  pointOfView: string;
  tense: string;
  styleProfile: string;
  characters: Blueprint["characters"];
  places: Blueprint["places"];
  timeline: string[];
  facts: string[];
  openThreads: string[];
  glossary: Blueprint["glossary"];
  chapterSummaries: { number: number; title: string; summary: string }[];
  /** Conflicts the author has not settled, with the chapter that raised each. */
  conflicts: (Conflict & { chapter: number })[];
}

export function newBible(brief: Brief, blueprint: Blueprint, styleProfile: string): Bible {
  return {
    premise: brief.premise,
    theme: blueprint.theme,
    reader: brief.reader,
    pointOfView: brief.pointOfView,
    tense: brief.tense,
    styleProfile,
    characters: structuredClone(blueprint.characters),
    places: structuredClone(blueprint.places),
    timeline: [...blueprint.timeline],
    facts: [...blueprint.facts],
    openThreads: [],
    glossary: structuredClone(blueprint.glossary),
    chapterSummaries: [],
    conflicts: [],
  };
}

/** Compares two statements, ignoring case, spacing and a final stop. */
export const statementKey = (line: string) => line.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!]+$/, "");

/** Tests whether a line states either version of an open conflict. */
function disputedLines(bible: Bible): (line: string) => boolean {
  const sides = new Set((bible.conflicts ?? []).flatMap((c) => [statementKey(c.existing), statementKey(c.incoming)]));
  return (line) => sides.has(statementKey(line));
}

export function keepOpen(bible: Bible, chapter: number, conflict: Conflict): void {
  const open = (bible.conflicts ??= []);
  if (!open.some((c) => c.existing === conflict.existing && c.incoming === conflict.incoming)) open.push({ ...conflict, chapter });
}

/** How an entry's field may be labelled when it is copied from a request. */
const LABEL = /^(role|voice|look|wants|goal|relationships):\s*/i;
const FIELDS = ["role", "voice", "look", "goal", "relationships"] as const;

/**
 * The author kept the chapter's version. It takes the old entry's place wherever that reads the same,
 * ignoring case and a final stop: a fact, a timeline line or a sentence of a chapter summary. Failing
 * those, the one character field, place description or glossary meaning that does. If none does, the
 * statement is recorded as a fact and nothing else is touched. Says whether an old entry was replaced.
 */
export function takeChapterVersion(bible: Bible, { existing, incoming }: Conflict): boolean {
  const key = statementKey(existing);
  const same = (line: string) => statementKey(line) === key;
  let replaced = false;
  const take = (line: string) => (same(line) ? ((replaced = true), incoming) : line);

  bible.facts = [...new Set(bible.facts.map(take))];
  bible.timeline = [...new Set(bible.timeline.map(take))];
  // A summary may be copied with its number and title, which are not part of it.
  const sentence = statementKey(existing.replace(/^\d+\.\s+[^:]*:\s*/, ""));
  for (const chapter of bible.chapterSummaries) {
    chapter.summary = chapter.summary
      .split(/(?<=[.!?])\s+/)
      .map((s) => (statementKey(s) === sentence || same(s) ? ((replaced = true), incoming) : s))
      .join(" ");
    if (statementKey(chapter.summary) === sentence) {
      chapter.summary = incoming;
      replaced = true;
    }
  }
  if (replaced) return true;

  const value = statementKey(existing.replace(LABEL, ""));
  const reads = (text: string) => statementKey(text) === value;
  const holders = [
    ...bible.characters.flatMap((c) => FIELDS.filter((f) => reads(c[f])).map((f) => () => void (c[f] = incoming))),
    ...bible.places
      .filter((p) => reads(p.description) || same(`${p.name}: ${p.description}`))
      .map((p) => () => void (p.description = incoming)),
    ...bible.glossary.filter((g) => reads(g.meaning) || same(`${g.term}: ${g.meaning}`)).map((g) => () => void (g.meaning = incoming)),
  ];
  // Two entries that read the same: there is no telling which one was meant.
  if (holders.length === 1) {
    holders[0]!();
    return true;
  }
  if (!bible.facts.includes(incoming)) bible.facts.push(incoming);
  return false;
}

/**
 * Records an approved chapter. A conflict is kept open and returned for the author to
 * settle; the existing entry is left as it was, and neither version is added.
 */
export function applyUpdate(bible: Bible, number: number, title: string, update: BibleUpdate): BibleUpdate["conflicts"] {
  const has = (name: string, list: { name: string }[]) => list.some((e) => e.name.toLowerCase() === name.toLowerCase());
  for (const conflict of update.conflicts) keepOpen(bible, number, conflict);
  const disputed = disputedLines(bible);

  bible.chapterSummaries = bible.chapterSummaries.filter((s) => s.number !== number);
  bible.chapterSummaries.push({ number, title, summary: update.summary });
  bible.chapterSummaries.sort((a, b) => a.number - b.number);

  bible.facts.push(...update.newFacts.filter((f) => !disputed(f) && !bible.facts.includes(f)));
  bible.timeline.push(...update.timeline.filter((t) => !disputed(t) && !bible.timeline.includes(t)));
  bible.characters.push(...update.newCharacters.filter((c) => !has(c.name, bible.characters)));
  bible.places.push(...update.newPlaces.filter((p) => !has(p.name, bible.places)));
  bible.glossary.push(...update.newTerms.filter((t) => !bible.glossary.some((g) => g.term === t.term)));

  const words = (name: string) => name.toLowerCase().split(/\s+/).filter(Boolean);
  for (const { name, note } of update.characterNotes) {
    if (disputed(note)) continue;
    // The full name, or part of the name of exactly one character. Anyone else is not guessed at:
    // the note is kept as a fact under the name given.
    const part = words(name);
    const partial = bible.characters.filter((c) => part.length && part.every((word) => words(c.name).includes(word)));
    const character =
      bible.characters.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? (partial.length === 1 ? partial[0] : undefined);
    if (character) character.relationships = `${character.relationships} After chapter ${number}: ${note}`.trim();
    else {
      const fact = `After chapter ${number}, ${name}: ${note}`;
      if (!bible.facts.includes(fact)) bible.facts.push(fact);
    }
  }

  const closed = new Set(update.threadsClosed);
  bible.openThreads = [...new Set([...bible.openThreads.filter((t) => !closed.has(t)), ...update.threadsOpened])];
  return update.conflicts;
}

const bullets = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "- none yet");

/** The part that stays the same for every scene of a chapter, so it can be cached. */
export function storySoFar(bible: Bible): string {
  const open = bible.conflicts ?? [];
  const disputed = disputedLines(bible);
  const fixed = (lines: string[]) => bullets(lines.filter((line) => !disputed(line)));
  const unsettled = open.map((c) => `Raised in chapter ${c.chapter}. One version: ${c.existing} Other version: ${c.incoming}`);
  return [
    "# Book Bible",
    `Premise: ${bible.premise}`,
    `Theme: ${bible.theme}`,
    `Reader: ${bible.reader}`,
    `Point of view: ${bible.pointOfView}`,
    `Tense: ${bible.tense}`,
    `Style profile: ${bible.styleProfile}`,
    `## Fixed facts\n${fixed(bible.facts)}`,
    `## Timeline\n${fixed(bible.timeline)}`,
    `## Open threads\n${bullets(bible.openThreads)}`,
    `## Glossary\n${bullets(bible.glossary.map((g) => `${g.term}: ${g.meaning}`))}`,
    `## Chapter summaries\n${bullets(bible.chapterSummaries.map((s) => `${s.number}. ${s.title}: ${s.summary}`))}`,
    ...(open.length ? [`## Unsettled: neither version is decided, and neither may be relied on\n${bullets(unsettled)}`] : []),
  ].join("\n\n");
}

/** Tests whether a character field or place description is, or holds, a disputed statement. */
function disputedEntry(bible: Bible): (label: string, value: string) => boolean {
  const sides = (bible.conflicts ?? [])
    .flatMap((c) => [statementKey(c.existing), statementKey(c.incoming)])
    .flatMap((side) => [side, side.replace(LABEL, "")]);
  return (label, value) => {
    const key = statementKey(value);
    if (!key) return false;
    const labelled = statementKey(`${label}: ${value}`);
    // Only a side of several words is looked for inside a longer field.
    return sides.some((side) => side === key || side.includes(labelled) || (side.split(" ").length > 2 && key.includes(side)));
  };
}

function describeEntries(characters: Bible["characters"], places: Bible["places"], show: (label: string, value: string) => string): string {
  const person = (c: Bible["characters"][number]) =>
    `${c.name} (${show("role", c.role)}). Voice: ${show("voice", c.voice)} Look: ${show("look", c.look)} Wants: ${show("wants", c.goal)} Relationships: ${show("relationships", c.relationships)}`;
  return [
    `## People\n${bullets(characters.map(person))}`,
    `## Places\n${bullets(places.map((p) => `${p.name}: ${show(p.name, p.description)}`))}`,
  ].join("\n\n");
}

/** Characters and places this scene or chapter mentions, plus the lead. Disputed details are held back. */
export function relevantEntries(bible: Bible, chapter: ChapterPlan, scene?: Scene): string {
  const haystack = [chapter.plan, chapter.purpose, chapter.change, scene?.goal, scene?.setting, scene?.change, ...(scene?.people ?? [])]
    .join(" ")
    .toLowerCase();
  // Whole words, so "Jo" is found without also finding "job". A short word counts only if it is capitalised.
  const wordIn = (part: string) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${part.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(haystack);
  const mentioned = (name: string) =>
    name.split(/\s+/).some((part) => (part.length > 2 || /^\p{Lu}./u.test(part)) && wordIn(part));
  const characters = bible.characters.filter((c, i) => i === 0 || mentioned(c.name));
  const places = bible.places.filter((p) => mentioned(p.name));
  const disputed = disputedEntry(bible);
  return describeEntries(characters, places, (label, value) => (disputed(label, value) ? "(unsettled, see above)" : value));
}

/** Every character and place in full, for checking a draft. Disputed details are marked. */
export function allEntries(bible: Bible): string {
  const disputed = disputedEntry(bible);
  return describeEntries(bible.characters, bible.places, (label, value) =>
    disputed(label, value) ? `${value} (unsettled, see above)` : value,
  );
}
