/**
 * US-02, end to end. `npm run samples` (and the drafting script) run as separate processes in a
 * throwaway copy of the project, with a fake key and a pretend API on this machine, so nothing is
 * billed. This proves what is sent, saved and logged, not how well a real model writes or reads.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Ledger } from "../src/server/ai/ledger.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const GENRES = ["fantasy", "romance", "self-help", "thriller"];
const STYLES = ["cinematic", "conversational", "humorous", "lyrical", "minimal"];
const LABELS: Record<string, string> = {
  cinematic: "Cinematic",
  conversational: "Conversational",
  humorous: "Humorous",
  lyrical: "Lyrical",
  minimal: "Minimal",
};

/** What a draft request is allowed to load, written out by hand so a change to the loader shows. */
const draftFiles = (genre: string, style: string, fiction = genre !== "self-help") => [
  "SKILL.md",
  `genres/${genre}.md`,
  `styles/${style}.md`,
  ...(fiction ? ["craft/scenes.md", "craft/dialogue.md", "craft/pacing.md"] : ["craft/argument-structure.md"]),
  "craft/openings.md",
  "craft/chapter-endings.md",
];

interface Seen {
  system: string;
  user: string;
  schema: string[];
  raw: string;
}

let project: string;
let server: Server;
let children: ChildProcess[];
let seen: Seen[];
/** Which genre and style each passage the pretend writer returned was asked for. */
let passages: Map<string, { genre: string; style: string }>;
let refuse: (request: Seen) => boolean;
/** How many of the five the pretend judge gets right, per judge call. */
let judgeRight: number[];

const skill = (path: string) =>
  readFileSync(join(project, "ai", "book-master", path), "utf8")
    .replaceAll("\r\n", "\n")
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .trim();
const joined = (files: string[]) => files.map(skill).join("\n\n---\n\n");
const slugsIn = (folder: string) => readdirSync(join(project, "ai", "book-master", folder)).map((f) => f.replace(/\.md$/, ""));

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "folio-us02-"));
  for (const part of ["src", "scripts", "ai", "fixtures", "package.json"]) {
    cpSync(join(REPO, part), join(project, part), { recursive: true });
  }
  symlinkSync(join(REPO, "node_modules"), join(project, "node_modules"), "junction");
  children = [];
  seen = [];
  passages = new Map();
  refuse = () => false;
  judgeRight = [];
  let judged = 0;
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = JSON.parse(raw) as {
        model: string;
        system: { text: string }[];
        messages: { content: { text: string }[] }[];
        output_config?: { format?: { schema: { properties: object } } };
      };
      const request: Seen = {
        system: body.system.map((b) => b.text).join(""),
        user: body.messages.flatMap((m) => m.content.map((c) => c.text)).join(""),
        schema: Object.keys(body.output_config?.format?.schema.properties ?? {}),
        raw,
      };
      seen.push(request);
      if (refuse(request)) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no" } }));
        return;
      }
      let text: string;
      if (!request.schema.length) text = write(request);
      else if (request.schema.includes("matches")) text = match(request, judgeRight[judged++] ?? 5);
      else text = draftingReply(request.schema);
      // Replies finish out of order, so a sample saved under the wrong name would show.
      setTimeout(() => send(res, body.model, text), Math.random() * 40);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterEach(async () => {
  for (const child of children) if (child.exitCode === null) child.kill("SIGKILL");
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  // Remove the link itself first, so the real node_modules can never be followed and deleted.
  unlinkSync(join(project, "node_modules"));
  rmSync(project, { recursive: true, force: true, maxRetries: 5 });
});

/** An opaque passage: nothing in it says which genre or style was asked for. */
function write({ system }: Seen): string {
  const genre = slugsIn("genres").find((g) => system.includes(skill(`genres/${g}.md`)));
  const style = slugsIn("styles").find((s) => system.includes(skill(`styles/${s}.md`)));
  const text = `Passage ${passages.size + 1} of the night. She counted the boxes twice.`;
  passages.set(text, { genre: genre ?? "none", style: style ?? "none" });
  return text;
}

const lettersIn = (user: string) =>
  [...user.matchAll(/## Sample ([A-Z])\n\n([\s\S]*?)(?=\n\n## Sample |$)/g)].map((m) => ({ letter: m[1]!, text: m[2]!.trim() }));

/** Names the first `right` samples correctly and the rest wrongly. */
function match({ user }: Seen, right: number): string {
  const matches = lettersIn(user).map(({ letter, text }, i) => {
    const truth = passages.get(text)!.style;
    return { letter, style: i < right ? truth : STYLES[(STYLES.indexOf(truth) + 1) % STYLES.length]! };
  });
  return JSON.stringify({ matches });
}

function draftingReply(fields: string[]): string {
  const answers: [string, () => object][] = [
    ["suggestions", () => ({ topic: "tone", question: "What tone?", suggestions: ["a", "b", "c"] })],
    ["premise", () => ({ workingTitle: "W", premise: "P", reader: "R", pointOfView: "third", tense: "past", tone: "calm", mustInclude: [], avoid: [], otherIdeas: [] })],
    ["titleOptions", () => ({
      titleOptions: ["T"], promise: "p", theme: "t", characters: [], places: [], keyTopics: [], timeline: [], facts: [], glossary: [],
      chapters: Array.from({ length: 30 }, (_, i) => ({ number: i + 1, title: `C${i + 1}`, purpose: "p", plan: "p", change: "c" })),
    })],
    ["scenes", () => ({ scenes: [{ goal: "g", setting: "s", people: [], change: "c", targetWords: 500 }] })],
    ["issues", () => ({ issues: [] })],
    ["summary", () => ({ summary: "s", newFacts: [], newCharacters: [], characterNotes: [], newPlaces: [], timeline: [], threadsOpened: [], threadsClosed: [], newTerms: [], conflicts: [] })],
    ["wouldReadOn", () => {
      const rating = { score: 7, evidence: ["x"] };
      return { continuity: rating, styleMatch: rating, repetition: rating, wouldReadOn: rating, biggestProblem: "p" };
    }],
  ];
  return JSON.stringify(answers.find(([field]) => fields.includes(field))![1]());
}

function send(res: ServerResponse, model: string, text: string): void {
  const event = (data: { type: string } & Record<string, unknown>) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  event({
    type: "message_start",
    message: { id: "m", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } },
  });
  event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
  event({ type: "content_block_stop", index: 0 });
  event({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 500 } });
  event({ type: "message_stop" });
  res.end();
}

/** The script as `npm run` starts it, without npm in between so it can always be stopped. */
function run(script: string, args: string[] = [], key: string | null = "fake-key"): Promise<{ code: number | null; out: string }> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|BOOK_|HTTPS?_PROXY)/i.test(k)));
  if (key) env.ANTHROPIC_API_KEY = key;
  env.AI_MODE = "claude";
  env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const command = (JSON.parse(readFileSync(join(project, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts[script]!;
  expect(command).toBe(`tsx scripts/${script}.ts`);
  const child = spawn(process.execPath, ["--import", "tsx", join("scripts", `${script}.ts`), ...args], { cwd: project, env });
  children.push(child);
  let out = "";
  child.stdout!.on("data", (d) => (out += d));
  child.stderr!.on("data", (d) => (out += d));
  return new Promise((resolve) => child.on("close", (code) => resolve({ code, out })));
}

const rows = () => new Ledger(join(project, "runs", "usage.jsonl"), 25).all();
const sampleDir = (genre: string) => join(project, "runs", "samples", genre);
const sample = (genre: string, style: string) => readFileSync(join(sampleDir(genre), `${genre}__${style}.md`), "utf8").trim();

/** Every sample of these genres is on disk, was asked for with its own files, and was logged with them. */
function checkSamples(genres: string[], fiction = (g: string) => g !== "self-help"): void {
  for (const genre of genres) {
    for (const style of STYLES) {
      const text = sample(genre, style);
      expect(passages.get(text), `${genre} ${style}`).toEqual({ genre, style });
      const files = draftFiles(genre, style, fiction(genre));
      const request = seen.find((s) => !s.schema.length && s.system === joined(files));
      expect(request, `request for ${genre} ${style} holds exactly its files`).toBeDefined();
      const logged = rows().filter((r) => r.step === `sample ${genre} ${style}`);
      expect(logged.map((r) => r.files)).toEqual([files]);
    }
  }
}

describe("US-02.1: every genre in every style, from the samples command", () => {
  it("US-02.1: one run writes all 20 combinations without error, and a rerun pays for none", { timeout: 60_000 }, async () => {
    const first = await run("samples");
    expect(first.code, first.out).toBe(0);
    for (const genre of GENRES) expect(first.out).toContain(`${genre}: 5 written, 0 already there, 0 failed`);
    expect(seen).toHaveLength(20);
    expect(rows()).toHaveLength(20);
    expect(rows().every((r) => r.stopReason === "end_turn" && r.run === `samples/${r.step.split(" ")[1]}`)).toBe(true);
    checkSamples(GENRES);

    const again = await run("samples");
    expect(again.code, again.out).toBe(0);
    for (const genre of GENRES) expect(again.out).toContain(`${genre}: 0 written, 5 already there, 0 failed`);
    expect(seen).toHaveLength(20);
  });

  it("US-02.1: --genre and --style write just that sample", { timeout: 40_000 }, async () => {
    const { code, out } = await run("samples", ["--genre", "fantasy", "--style", "minimal"]);
    expect(code, out).toBe(0);
    expect(seen).toHaveLength(1);
    expect(readdirSync(sampleDir("fantasy")).sort()).toEqual(["fantasy__minimal.made-with", "fantasy__minimal.md"]);
  });

  it("US-02.1: a failed sample is reported with exit code 1, logged, and retried alone", { timeout: 40_000 }, async () => {
    const humorous = () => skill("styles/humorous.md");
    refuse = (request) => request.system.includes(humorous());
    const { code, out } = await run("samples", ["--genre", "romance"]);
    expect(code, out).toBe(1);
    expect(out).toContain("romance: 4 written, 0 already there, 1 failed");
    expect(out).toContain("romance__humorous.md");
    expect(existsSync(join(sampleDir("romance"), "romance__humorous.md"))).toBe(false);
    const failed = rows().filter((r) => r.stopReason.startsWith("failed"));
    expect(failed.map((r) => r.files)).toEqual([draftFiles("romance", "humorous")]);

    refuse = () => false;
    const again = await run("samples", ["--genre", "romance"]);
    expect(again.code, again.out).toBe(0);
    expect(again.out).toContain("romance: 1 written, 4 already there, 0 failed");
    expect(seen).toHaveLength(6);
  });

  it("US-02.1: a wrong name, run or cap is refused before anything is sent", { timeout: 60_000 }, async () => {
    for (const args of [["--genre", "poetry"], ["--style", "noir"], ["--check", "poetry"], ["--genre=../x"], ["--run", "../x"], ["--cap", "25.01"]]) {
      const { code, out } = await run("samples", args);
      expect(code, `${args.join(" ")}\n${out}`).not.toBe(0);
    }
    expect(seen).toHaveLength(0);
    expect(existsSync(join(project, "runs"))).toBe(false);
  });
});

describe("US-02.2: the blind style check, with a pretend reviewer", () => {
  it("US-02.2: nothing sent to the reviewer says which sample is which, and the middle score counts", { timeout: 40_000 }, async () => {
    expect((await run("samples", ["--genre", "thriller"])).code).toBe(0);
    judgeRight = [5, 1, 4];
    const { code, out } = await run("samples", ["--check", "thriller"]);
    expect(code, out).toBe(0);
    expect(out).toContain("Reading 1: 5 of 5");
    expect(out).toContain("Reading 2: 1 of 5");
    expect(out).toContain("Reading 3: 4 of 5");
    expect(out).toContain("Middle score: 4 of 5");

    const judged = seen.filter((s) => s.schema.includes("matches"));
    expect(judged).toHaveLength(3);
    const texts = STYLES.map((s) => sample("thriller", s));
    for (const request of judged) {
      // Each reading is a fresh call: one message, no earlier answers, the same guidance.
      expect((JSON.parse(request.raw) as { messages: unknown[] }).messages).toHaveLength(1);
      expect(request.system).toBe(judged[0]!.system);
      // The material is the five samples under letters and nothing else.
      const parts = lettersIn(request.user);
      expect(parts.map((p) => p.letter)).toEqual(["A", "B", "C", "D", "E"]);
      expect(parts.map((p) => p.text).sort()).toEqual([...texts].sort());
      expect(request.user).toBe(parts.map((p) => `## Sample ${p.letter}\n\n${p.text}`).join("\n\n"));
      for (const style of STYLES) {
        expect(request.raw).not.toContain(`thriller__${style}`);
        const example = skill(`styles/${style}.md`).split("## Sample\n")[1]!.trim();
        expect(request.system).not.toContain(example.slice(0, 60));
      }
      // Guidance is listed in one fixed order, whatever order the samples are in.
      expect([...request.system.matchAll(/\(id: ([a-z-]+)\)/g)].map((m) => m[1])).toEqual(STYLES);
    }
    const logged = rows().filter((r) => r.role === "judge");
    expect(logged.map((r) => r.files)).toEqual(Array(3).fill(STYLES.map((s) => `styles/${s}.md`)));

    // The sheet for a human reader follows the first reading and holds no answers.
    const sheet = readFileSync(join(sampleDir("thriller"), "blind-test.md"), "utf8");
    const onSheet = lettersIn(sheet.trim());
    expect(onSheet.map((p) => p.text)).toEqual(lettersIn(judged[0]!.user).map((p) => p.text));
    const answers = readFileSync(join(sampleDir("thriller"), "blind-answers.md"), "utf8");
    for (const { letter, text } of onSheet) expect(answers).toContain(`- ${letter}: ${LABELS[passages.get(text)!.style]}`);
  });

  it("US-02.2: the check is refused, unpaid, while a style has no sample", { timeout: 40_000 }, async () => {
    expect((await run("samples", ["--genre", "romance", "--style", "lyrical"])).code).toBe(0);
    const { code, out } = await run("samples", ["--check", "romance"]);
    expect(code).not.toBe(0);
    expect(out).toContain("romance__minimal.md");
    expect(seen).toHaveLength(1);
  });
});

describe("US-02.2: the check measures the guidance as it is now, and keeps earlier work", () => {
  it("US-02.2: after a style file changes, the check is refused until that sample is written again", { timeout: 60_000 }, async () => {
    expect((await run("samples", ["--genre", "thriller"])).code).toBe(0);
    const file = join(project, "ai", "book-master", "styles", "lyrical.md");
    writeFileSync(file, readFileSync(file, "utf8").replace("## Sentence rhythm", "## Sentence rhythm\nLonger than before."));

    const refused = await run("samples", ["--check", "thriller"]);
    expect(refused.code).not.toBe(0);
    expect(refused.out).toContain("thriller__lyrical.md");
    expect(seen).toHaveLength(5);

    const again = await run("samples", ["--genre", "thriller"]);
    expect(again.out).toContain("thriller: 1 written, 4 already there, 0 failed");
    const checked = await run("samples", ["--check", "thriller"]);
    expect(checked.code, checked.out).toBe(0);
  });

  it("US-02.2: a second check keeps the first sheet and what was written on it", { timeout: 60_000 }, async () => {
    expect((await run("samples", ["--genre", "thriller"])).code).toBe(0);
    expect((await run("samples", ["--check", "thriller"])).code).toBe(0);
    const sheet = join(sampleDir("thriller"), "blind-test.md");
    const marked = `${readFileSync(sheet, "utf8")}\nMy guess: A is lyrical.\n`;
    writeFileSync(sheet, marked);
    const answers = readFileSync(join(sampleDir("thriller"), "blind-answers.md"), "utf8");

    expect((await run("samples", ["--check", "thriller"])).code).toBe(0);
    expect(readFileSync(join(sampleDir("thriller"), "blind-test-1.md"), "utf8")).toBe(marked);
    expect(readFileSync(join(sampleDir("thriller"), "blind-answers-1.md"), "utf8")).toBe(answers);
    expect(readFileSync(sheet, "utf8")).not.toContain("My guess");
  });
});

describe("US-02.4: drafting refuses a name that is not there, before paying", () => {
  it("US-02.4: an unknown genre or style sends nothing", { timeout: 40_000 }, async () => {
    for (const args of [["--genre", "poetry"], ["--style", "noir"]]) {
      const { code, out } = await run("phase0", ["--idea", "A locked room", ...args, "--run", "t"]);
      expect(code, out).not.toBe(0);
      expect(out).toContain("must be one of");
    }
    expect(seen).toHaveLength(0);
  });
});

/** Every row of a drafted and scored book, by the step that wrote it. */
function expectedFiles(step: string, genre: string, style: string): string[] {
  const fiction = genre !== "self-help" && genre !== "cookbooks";
  const g = `genres/${genre}.md`;
  const s = `styles/${style}.md`;
  const craft = (...names: string[]) => names.map((n) => `craft/${n}.md`);
  if (step === "brief" || step.startsWith("interview")) return ["SKILL.md", g];
  if (step === "blueprint") {
    return ["SKILL.md", g, s, ...craft(...(fiction ? [] : ["argument-structure"]), "openings", "chapter-endings")];
  }
  if (step.endsWith(" plan")) {
    return ["SKILL.md", g, ...craft(fiction ? "scenes" : "argument-structure", "pacing", "openings", "chapter-endings")];
  }
  if (/ (scene|section) \d+$/.test(step)) return draftFiles(genre, style, fiction);
  if (step.endsWith(" edit")) {
    const checks = ["continuity", "repetition", "cliches", "style-match", ...(fiction ? [] : ["factual-claims"])];
    return ["SKILL.md", g, s, ...checks.map((n) => `checks/${n}.md`)];
  }
  if (step.endsWith(" memory")) return ["SKILL.md", "checks/continuity.md"];
  if (step.startsWith("reading ")) return [g, s];
  throw new Error(`Unexpected step: ${step}`);
}

describe("US-02.3: a book's requests load only their step's files, and the log lists them", () => {
  for (const [book, style] of [["thriller", "cinematic"], ["self-help", ""]] as const) {
    it(`US-02.3: drafting and scoring a ${book} chapter`, { timeout: 60_000 }, async () => {
      const chosen = style || (JSON.parse(readFileSync(join(project, "fixtures", `${book}.json`), "utf8")) as { style: string }).style;
      const written = await run("phase0", ["--book", book, "--chapters", "1", "--run", "t"]);
      expect(written.code, written.out).toBe(0);
      const scored = await run("score", ["--run", "t"]);
      expect(scored.code, scored.out).toBe(0);

      const logged = rows();
      // 5 questions, brief, blueprint, plan, draft, edit, memory and 3 readings.
      expect(logged).toHaveLength(14);
      expect(seen).toHaveLength(14);
      for (const row of logged) expect(row.files, row.step).toEqual(expectedFiles(row.step, book, chosen));

      // What was logged is what was sent: the draft request holds those files and no others.
      const draft = seen.filter((s) => !s.schema.length);
      expect(draft).toHaveLength(1);
      expect(draft[0]!.system).toBe(joined(draftFiles(book, chosen)));
    });
  }
});

describe("US-02.4: a genre file added to the folder, with no code changed", () => {
  const addGenre = (slug: string, label: string, kind: string) =>
    writeFileSync(
      join(project, "ai", "book-master", "genres", `${slug}.md`),
      // Windows line endings, as an editor on this machine would save it.
      `---\r\nname: ${slug}\r\nkind: ${kind}\r\nlabel: ${label}\r\n---\r\n\r\n# Genre: ${slug}\r\n\r\n## Reader expectations\r\nOnly in ${slug}: a locked door and the reason for it.\r\n`,
    );

  it("US-02.4: the next run lists it, writes and checks its samples, and drafts a book in it", { timeout: 90_000 }, async () => {
    const before = await run("samples", ["--list"], null);
    expect(before.code, before.out).toBe(0);
    expect(before.out).toContain(`Genres: ${GENRES.join(", ")}\n`);

    addGenre("mystery", "Mystery", "fiction");
    const listed = await run("samples", ["--list"], null);
    expect(listed.out).toContain("Genres: fantasy, mystery, romance, self-help, thriller");
    expect(seen).toHaveLength(0);

    const written = await run("samples", ["--genre", "mystery"]);
    expect(written.code, written.out).toBe(0);
    expect(written.out).toContain("mystery: 5 written, 0 already there, 0 failed");
    checkSamples(["mystery"]);

    const checked = await run("samples", ["--check", "mystery"]);
    expect(checked.code, checked.out).toBe(0);
    expect(checked.out).toContain("Middle score: 5 of 5");

    const drafted = await run("phase0", ["--idea", "A locked room", "--genre", "mystery", "--style", "minimal", "--chapters", "1", "--run", "t"]);
    expect(drafted.code, drafted.out).toBe(0);
    const logged = rows().filter((r) => r.run === "t/custom");
    expect(logged).toHaveLength(11);
    for (const row of logged) expect(row.files, row.step).toEqual(expectedFiles(row.step, "mystery", "minimal"));
  });

  it("US-02.4: a new non-fiction genre joins the run of all genres and is treated as non-fiction", { timeout: 60_000 }, async () => {
    addGenre("cookbooks", "Cookbooks", "nonfiction");
    const { code, out } = await run("samples", ["--style", "lyrical"]);
    expect(code, out).toBe(0);
    expect(out).toContain("cookbooks: 1 written");
    expect(seen).toHaveLength(5);
    const logged = rows().filter((r) => r.step === "sample cookbooks lyrical");
    expect(logged.map((r) => r.files)).toEqual([draftFiles("cookbooks", "lyrical", false)]);
    expect(seen.some((s) => s.system === joined(draftFiles("cookbooks", "lyrical", false)))).toBe(true);
  });
});
