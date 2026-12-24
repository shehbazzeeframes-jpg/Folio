/** Long-term memory for one book. */
import type { BibleUpdate, Blueprint, Brief, ChapterPlan, Scene } from "./schemas.js";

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
  };
}

/**
 * Records an approved chapter. A conflicting fact is returned for the author to
 * settle; the existing entry is left as it was.
 */
export function applyUpdate(bible: Bible, number: number, title: string, update: BibleUpdate): BibleUpdate["conflicts"] {
  const has = (name: string, list: { name: string }[]) => list.some((e) => e.name.toLowerCase() === name.toLowerCase());
  const disputed = new Set(update.conflicts.map((c) => c.incoming));

  bible.chapterSummaries = bible.chapterSummaries.filter((s) => s.number !== number);
  bible.chapterSummaries.push({ number, title, summary: update.summary });
  bible.chapterSummaries.sort((a, b) => a.number - b.number);

  bible.facts.push(...update.newFacts.filter((f) => !disputed.has(f) && !bible.facts.includes(f)));
  bible.timeline.push(...update.timeline.filter((t) => !bible.timeline.includes(t)));
  bible.characters.push(...update.newCharacters.filter((c) => !has(c.name, bible.characters)));
  bible.places.push(...update.newPlaces.filter((p) => !has(p.name, bible.places)));
  bible.glossary.push(...update.newTerms.filter((t) => !bible.glossary.some((g) => g.term === t.term)));

  for (const { name, note } of update.characterNotes) {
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
  return [
    "# Book Bible",
    `Premise: ${bible.premise}`,
    `Theme: ${bible.theme}`,
    `Reader: ${bible.reader}`,
    `Point of view: ${bible.pointOfView}`,
    `Tense: ${bible.tense}`,
    `Style profile: ${bible.styleProfile}`,
    `## Fixed facts\n${bullets(bible.facts)}`,
    `## Timeline\n${bullets(bible.timeline)}`,
    `## Open threads\n${bullets(bible.openThreads)}`,
    `## Glossary\n${bullets(bible.glossary.map((g) => `${g.term}: ${g.meaning}`))}`,
    `## Chapter summaries\n${bullets(bible.chapterSummaries.map((s) => `${s.number}. ${s.title}: ${s.summary}`))}`,
  ].join("\n\n");
}

/** Characters and places this scene or chapter mentions, plus the lead. */
export function relevantEntries(bible: Bible, chapter: ChapterPlan, scene?: Scene): string {
  const haystack = [chapter.plan, chapter.purpose, chapter.change, scene?.goal, scene?.setting, scene?.change, ...(scene?.people ?? [])]
    .join(" ")
    .toLowerCase();
  const mentioned = (name: string) => name.split(/\s+/).some((part) => part.length > 2 && haystack.includes(part.toLowerCase()));
  const characters = bible.characters.filter((c, i) => i === 0 || mentioned(c.name));
  const places = bible.places.filter((p) => mentioned(p.name));
  return [
    `## People\n${bullets(
      characters.map(
        (c) => `${c.name} (${c.role}). Voice: ${c.voice} Look: ${c.look} Wants: ${c.goal} Relationships: ${c.relationships}`,
      ),
    )}`,
    `## Places\n${bullets(places.map((p) => `${p.name}: ${p.description}`))}`,
  ].join("\n\n");
}
