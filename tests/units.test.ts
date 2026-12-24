import { describe, expect, it } from "vitest";
import { applyUpdate, newBible } from "../src/server/ai/bible.js";
import { median } from "../src/server/ai/judge.js";
import { loadSkill } from "../src/server/ai/loader.js";
import { measure } from "../src/server/ai/metrics.js";
import { costUsd } from "../src/server/ai/pricing.js";
import { applyFixes } from "../src/server/ai/roles/editor.js";
import type { Blueprint, Brief, Issue } from "../src/server/ai/schemas.js";
import { edges, tail } from "../src/server/ai/text.js";

const GENRES = ["romance", "thriller", "self-help"];
const STYLES = ["lyrical", "cinematic", "conversational", "humorous"];
const STEPS = ["interview", "blueprint", "scenePlan", "write", "edit", "memory", "judge"] as const;

describe("skill loader", () => {
  it("loads every step for every genre and style pairing", () => {
    for (const genre of GENRES)
      for (const style of STYLES)
        for (const step of STEPS) expect(loadSkill(step, { genre, style }).system.length).toBeGreaterThan(300);
  });

  it("loads only the files the step needs", () => {
    const fiction = loadSkill("write", { genre: "romance", style: "lyrical" }).files;
    expect(fiction).toContain("craft/dialogue.md");
    expect(fiction.some((f) => f.startsWith("checks/"))).toBe(false);
    expect(fiction.filter((f) => f.startsWith("genres/"))).toEqual(["genres/romance.md"]);
    expect(loadSkill("edit", { genre: "self-help", style: "conversational" }).files).toContain("checks/factual-claims.md");
  });

  it("rejects names that are not skill files", () => {
    expect(() => loadSkill("write", { genre: "../SKILL", style: "lyrical" })).toThrow("Not a valid");
    expect(() => loadSkill("write", { genre: "romance", style: "noir" })).toThrow("not found");
  });
});

describe("editor fixes", () => {
  const issue = (quote: string, severity: "serious" | "minor" = "serious"): Issue => ({
    type: "other",
    severity,
    quote,
    problem: "p",
    replacement: "NEW",
  });

  it("applies only serious fixes whose quote occurs once", () => {
    const result = applyFixes("one two three two", { issues: [issue("one"), issue("two"), issue("three", "minor"), issue("gone")] });
    expect(result.text).toBe("NEW two three two");
    expect(result.applied).toHaveLength(1);
    expect(result.unapplied.map((i) => i.quote)).toEqual(["two", "gone"]);
  });
});

describe("Book Bible", () => {
  it("reports a conflicting fact and keeps the old one", () => {
    const bible = newBible(
      { premise: "p", reader: "r", pointOfView: "third", tense: "past" } as Brief,
      { theme: "t", characters: [], places: [], timeline: [], facts: ["She is 30"], glossary: [] } as unknown as Blueprint,
      "s",
    );
    const conflicts = applyUpdate(bible, 1, "One", {
      summary: "x",
      newFacts: ["She is 34", "It is June"],
      newCharacters: [],
      characterNotes: [],
      newPlaces: [],
      timeline: [],
      threadsOpened: [],
      threadsClosed: [],
      newTerms: [],
      conflicts: [{ existing: "She is 30", incoming: "She is 34" }],
    });
    expect(conflicts).toHaveLength(1);
    expect(bible.facts).toEqual(["She is 30", "It is June"]);
  });
});

describe("costs and counts", () => {
  it("prices tokens per model, with Haiku's long-prompt tier", () => {
    const t = { input: 1_000_000, write5m: 0, write1h: 0, read: 0, output: 1_000_000 };
    expect(costUsd("claude-opus-5-6", t)).toBeCloseTo(24);
    expect(costUsd("claude-haiku-5-5", t)).toBeCloseTo(3);
    expect(costUsd("claude-haiku-5-5", { ...t, input: 50_000, output: 0 })).toBeCloseTo(0.005);
    expect(costUsd("some-new-model", t)).toBeCloseTo(60);
  });

  it("counts machine habits", () => {
    const m = measure("It was not just rain but a warning. Elara saw the red door again. Elara saw the red door again. Elara saw the red door again.");
    expect(m.notXButY).toBe(1);
    expect(m.stockNames).toEqual(["Elara"]);
    expect(m.repeatedPhrases[0]!.count).toBe(3);
  });

  it("finds chapter edges, recent text and the middle score", () => {
    expect(edges("First one. Middle.\n\n* * *\n\nLast one.")).toEqual({ opening: "First one.", closing: "Last one." });
    expect(tail("a b c\n\nd e\n\nf", 3)).toBe("d e\n\nf");
    expect(median([7, 3, 5])).toBe(5);
    expect(median([4, 6])).toBe(5);
  });
});
