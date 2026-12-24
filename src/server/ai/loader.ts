import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "ai", "book-master");

export type Step = "interview" | "blueprint" | "scenePlan" | "write" | "edit" | "memory" | "judge";
export type Kind = "fiction" | "nonfiction";

export interface Choice {
  genre: string;
  style: string;
}

export interface LoadedSkill {
  system: string;
  files: string[];
}

function read(path: string): string {
  const full = join(SKILL_DIR, path);
  if (!existsSync(full)) throw new Error(`Skill file not found: ${path}`);
  return readFileSync(full, "utf8").replaceAll("\r\n", "\n");
}

function body(text: string): string {
  return text.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
}

function named(folder: "genres" | "styles", slug: string): string {
  if (!/^[a-z][a-z-]*$/.test(slug)) throw new Error(`Not a valid ${folder} name: ${slug}`);
  return `${folder}/${slug}.md`;
}

export function genreKind(genre: string): Kind {
  const kind = /^kind: (fiction|nonfiction)$/m.exec(read(named("genres", genre)))?.[1];
  if (!kind) throw new Error(`Genre ${genre} has no kind in its frontmatter`);
  return kind as Kind;
}

function filesFor(step: Step, { genre, style }: Choice): string[] {
  const g = named("genres", genre);
  const s = named("styles", style);
  const fiction = genreKind(genre) === "fiction";
  const craft = (...names: string[]) => names.map((n) => `craft/${n}.md`);
  const checks = (...names: string[]) => names.map((n) => `checks/${n}.md`);

  switch (step) {
    case "interview":
      return ["SKILL.md", g];
    case "blueprint":
      return ["SKILL.md", g, s, ...craft(...(fiction ? [] : ["argument-structure"]), "openings", "chapter-endings")];
    case "scenePlan":
      return ["SKILL.md", g, ...craft(fiction ? "scenes" : "argument-structure", "pacing", "openings", "chapter-endings")];
    case "write":
      // The same set for every scene of a book, so the prompt cache holds.
      return [
        "SKILL.md",
        g,
        s,
        ...craft(...(fiction ? ["scenes", "dialogue", "pacing"] : ["argument-structure"]), "openings", "chapter-endings"),
      ];
    case "edit":
      return ["SKILL.md", g, s, ...checks("continuity", "repetition", "cliches", "style-match", ...(fiction ? [] : ["factual-claims"]))];
    case "memory":
      return ["SKILL.md", ...checks("continuity")];
    case "judge":
      return [g, s];
  }
}

export function loadSkill(step: Step, choice: Choice): LoadedSkill {
  const files = filesFor(step, choice);
  return { files, system: files.map((f) => body(read(f))).join("\n\n---\n\n") };
}
