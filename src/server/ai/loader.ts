import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "ai", "book-master");

export type Step = "interview" | "blueprint" | "scenePlan" | "write" | "edit" | "memory" | "judge";
export type Kind = "fiction" | "nonfiction";
type Folder = "genres" | "styles";

export interface Choice {
  genre: string;
  style: string;
}

export interface Genre {
  slug: string;
  label: string;
  kind: Kind;
}

export interface Style {
  slug: string;
  label: string;
}

export interface LoadedSkill {
  system: string;
  files: string[];
}

function read(path: string): string {
  const full = join(SKILL_DIR, path);
  if (!existsSync(full)) throw new Error(`Skill file not found: ${path}`);
  return readFileSync(full, "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
}

function body(text: string): string {
  return text.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
}

function named(folder: Folder, slug: string): string {
  if (!/^[a-z][a-z-]*$/.test(slug)) throw new Error(`Not a valid ${folder} name: ${slug} (${folder}/${slug}.md)`);
  return `${folder}/${slug}.md`;
}

/** The frontmatter of a genre or style file, checked. Errors name the file. */
function header(folder: Folder, slug: string): { path: string; label: string; kind: string | undefined } {
  const path = named(folder, slug);
  const block = /^---\n([\s\S]*?)\n---\n/.exec(read(path))?.[1];
  if (block === undefined) throw new Error(`${path} has no frontmatter`);
  const fields = new Map([...block.matchAll(/^(\w+):[ \t]*(.*?)[ \t]*$/gm)].map((m) => [m[1]!, m[2]!]));
  if (fields.get("name") !== slug) throw new Error(`${path}: the frontmatter needs "name: ${slug}"`);
  const label = fields.get("label");
  if (!label) throw new Error(`${path} has no label in its frontmatter`);
  return { path, label, kind: fields.get("kind") };
}

function genreInfo(slug: string): Genre {
  const { path, label, kind } = header("genres", slug);
  if (kind !== "fiction" && kind !== "nonfiction") {
    throw new Error(`${path}: the frontmatter needs "kind: fiction" or "kind: nonfiction"`);
  }
  return { slug, label, kind };
}

/** Read from the folder every time, so a new file needs no code. */
function slugs(folder: Folder): string[] {
  return readdirSync(join(SKILL_DIR, folder))
    .filter((f) => f.endsWith(".md") && !f.startsWith("."))
    .map((f) => f.slice(0, -".md".length))
    .sort();
}

export function listGenres(): Genre[] {
  return slugs("genres").map(genreInfo);
}

export function listStyles(): Style[] {
  return slugs("styles").map((slug) => ({ slug, label: header("styles", slug).label }));
}

export function genreKind(genre: string): Kind {
  return genreInfo(genre).kind;
}

/** A style's guidance without its sample, for matching a text to a style without giving it away. */
export function styleGuide(style: string): LoadedSkill {
  const file = named("styles", style);
  const sections = body(read(file)).split(/^(?=## )/m);
  return { files: [file], system: sections.filter((s) => !s.startsWith("## Sample")).join("").trim() };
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
