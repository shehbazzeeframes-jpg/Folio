import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyUpdate, newBible } from "../src/server/ai/bible.js";
import { median } from "../src/server/ai/judge.js";
import type { Llm } from "../src/server/ai/llm.js";
import { listGenres, listStyles, loadSkill } from "../src/server/ai/loader.js";
import { measure } from "../src/server/ai/metrics.js";
import { costUsd } from "../src/server/ai/pricing.js";
import { applyFixes } from "../src/server/ai/roles/editor.js";
import type { Blueprint, Brief, Issue } from "../src/server/ai/schemas.js";
import { blindCheck } from "../src/server/ai/stylecheck.js";
import { edges, tail } from "../src/server/ai/text.js";

const GENRES = ["romance", "thriller", "fantasy", "self-help"];
const STYLES = ["minimal", "lyrical", "conversational", "humorous", "cinematic"];
const STEPS = ["interview", "blueprint", "scenePlan", "write", "edit", "memory", "judge"] as const;

describe("skill loader", () => {
  it("US-02.1: loads every step for all 20 genre and style pairings", { timeout: 30_000 }, () => {
    expect(listGenres().map((g) => g.slug)).toEqual([...GENRES].sort());
    expect(listStyles().map((s) => s.slug)).toEqual([...STYLES].sort());
    for (const genre of GENRES)
      for (const style of STYLES)
        for (const step of STEPS) expect(loadSkill(step, { genre, style }).system.length).toBeGreaterThan(300);
  });

  it("US-02.3: loads only the files the step needs", () => {
    const fiction = loadSkill("write", { genre: "romance", style: "lyrical" }).files;
    expect(fiction).toContain("craft/dialogue.md");
    expect(fiction.some((f) => f.startsWith("checks/"))).toBe(false);
    expect(fiction.filter((f) => f.startsWith("genres/"))).toEqual(["genres/romance.md"]);
    expect(loadSkill("edit", { genre: "self-help", style: "conversational" }).files).toContain("checks/factual-claims.md");
  });

  it("US-02.3: a draft request is exactly these files, for fiction and non-fiction", () => {
    const fiction = ["craft/scenes.md", "craft/dialogue.md", "craft/pacing.md"];
    for (const genre of GENRES)
      for (const style of STYLES)
        expect(loadSkill("write", { genre, style }).files).toEqual([
          "SKILL.md",
          `genres/${genre}.md`,
          `styles/${style}.md`,
          ...(genre === "self-help" ? ["craft/argument-structure.md"] : fiction),
          "craft/openings.md",
          "craft/chapter-endings.md",
        ]);
  });

  it("US-02.2: the blind reading order changes between readings, and no answer counts as wrong", async () => {
    const dir = mkdtempSync(join(tmpdir(), "folio-blind-"));
    try {
      for (const style of STYLES) writeFileSync(join(dir, `thriller__${style}.md`), `Text ${style}.`);
      const orders: string[] = [];
      const llm: Llm = {
        text: async () => "",
        json: async (request, schema) => {
          orders.push(request.blocks[0]!.text);
          return schema.parse({ matches: [] });
        },
      };
      const readings = await blindCheck(llm, "thriller", dir, 30);
      // Thirty shuffles of five all coming out alike is practically impossible.
      expect(new Set(orders).size).toBeGreaterThan(1);
      expect(readings.every((r) => r.correct === 0 && r.of === 5)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("US-02.3: rejects names that are not skill files", () => {
    expect(() => loadSkill("write", { genre: "../SKILL", style: "lyrical" })).toThrow("Not a valid");
    expect(() => loadSkill("write", { genre: "romance", style: "noir" })).toThrow("not found");
  });
});

describe("editor fixes", () => {
  const issue = (quote: string, severity: "serious" | "minor" = "serious"): Issue => ({
    type: "other",
    severity,
    quote,
    contradicts: "",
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
