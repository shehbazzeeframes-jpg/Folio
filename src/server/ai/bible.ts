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
 * The author kept the chapter's version. It takes the old entry's place: a fact or timeline line,
 * or else the one character field or place description that reads the same. If none does, the
 * statement is recorded as a fact and nothing else is touched.
 */
export function takeChapterVersion(bible: Bible, { existing, incoming }: Conflict): void {
  if (bible.facts.includes(existing) || bible.timeline.includes(existing)) {
    const swap = (lines: string[]) => [...new Set(lines.map((line) => (line === existing ? incoming : line)))];
    bible.facts = swap(bible.facts);
    bible.timeline = swap(bible.timeline);
    return;
  }
  const value = existing.replace(LABEL, "").trim();
  const holders = [
    ...bible.characters.flatMap((c) => FIELDS.filter((f) => c[f].trim() === value).map((f) => () => void (c[f] = incoming))),
    ...bible.places
      .filter((p) => p.description.trim() === value || `${p.name}: ${p.description}` === existing)
      .map((p) => () => void (p.description = incoming)),
  ];
  // Two entries that read the same: there is no telling which one was meant.
  if (holders.length === 1) holders[0]!();
  else if (!bible.facts.includes(incoming)) bible.facts.push(incoming);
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

  for (const { name, note } of update.characterNotes) {
    if (disputed(note)) continue;
    const character = bible.characters.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (character) character.relationships = `${character.relationships} After chapter ${number}: ${note}`.trim();
  }

  const closed = new Set(update.threadsClosed);
  bible.openThreads = [...bible.openThreads.filter((t) => !closed.has(t)), ...update.threadsOpened];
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
  const mentioned = (name: string) => name.split(/\s+/).some((part) => part.length > 2 && haystack.includes(part.toLowerCase()));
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
