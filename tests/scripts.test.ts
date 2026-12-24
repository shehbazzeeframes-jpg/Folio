/**
 * US-03, end to end. The real scripts run as separate processes in a throwaway copy of the
 * project, with a fake key and a pretend API on this machine, so nothing is billed.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Ledger } from "../src/server/ai/ledger.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const INPUT = 1000;
const OUTPUT = 500;

type Role = "interviewer" | "architect" | "writer" | "editor" | "memory" | "judge";
interface Seen {
  role: Role;
  model: string;
  body: string;
}
/** "ok" answers, "refuse" is HTTP 400, "hang" starts a reply and never ends it. */
type Plan = (request: Seen, index: number) => "ok" | "refuse" | "hang";

let project: string;
let server: Server;
let children: ChildProcess[];
let seen: Seen[];
let plan: Plan;
let delayMs: number;

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "folio-e2e-"));
  for (const part of ["src", "scripts", "ai", "fixtures", "package.json"]) {
    cpSync(join(REPO, part), join(project, part), { recursive: true });
  }
  symlinkSync(join(REPO, "node_modules"), join(project, "node_modules"), "junction");
  seen = [];
  children = [];
  plan = () => "ok";
  delayMs = 0;
  let scenes = 0;
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = JSON.parse(raw) as { model: string; output_config?: { format?: { schema: { properties: object } } } };
      const fields = Object.keys(body.output_config?.format?.schema.properties ?? {});
      const request: Seen = { role: roleOf(fields), model: body.model, body: raw };
      const action = plan(request, seen.push(request) - 1);
      if (action === "refuse") {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no" } }));
        return;
      }
      const text = request.role === "writer" ? `Scene ${++scenes} opens. It rained on the roof and she counted the boxes.` : reply(fields, raw);
      send(res, body.model, text, action === "hang");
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

function roleOf(fields: string[]): Role {
  if (!fields.length) return "writer";
  if (fields.includes("suggestions") || fields.includes("premise")) return "interviewer";
  if (fields.includes("titleOptions") || fields.includes("scenes")) return "architect";
  if (fields.includes("issues")) return "editor";
  if (fields.includes("summary")) return "memory";
  return "judge";
}

function reply(fields: string[], raw: string): string {
  const rating = { score: 7, evidence: ["x"] };
  const answers: [string, () => object][] = [
    ["suggestions", () => ({ topic: "tone", question: "What tone?", suggestions: ["a", "b", "c"] })],
    ["premise", () => ({ workingTitle: "W", premise: "P", reader: "R", pointOfView: "third", tense: "past", tone: "calm", mustInclude: [], avoid: [], otherIdeas: [] })],
    ["titleOptions", () => ({
      titleOptions: ["T"], promise: "p", theme: "t", characters: [], places: [], keyTopics: [], timeline: [], facts: [], glossary: [],
      chapters: Array.from({ length: 30 }, (_, i) => ({ number: i + 1, title: `C${i + 1}`, purpose: "p", plan: "p", change: "c" })),
    })],
    ["scenes", () => ({ scenes: [{ goal: "g", setting: "s", people: [], change: "c", targetWords: 500 }] })],
    ["issues", () => {
      // A serious finding whose quote is in the draft exactly once.
      const quote = /## Draft of chapter \d+\\n(Scene \d+ opens\.)/.exec(raw)?.[1] ?? "not found";
      return { issues: [{ type: "cliche", severity: "serious", quote, problem: "p", replacement: "FIXED." }] };
    }],
    ["summary", () => ({ summary: "s", newFacts: [], newCharacters: [], characterNotes: [], newPlaces: [], timeline: [], threadsOpened: [], threadsClosed: [], newTerms: [], conflicts: [] })],
    ["wouldReadOn", () => ({ continuity: rating, styleMatch: rating, repetition: rating, wouldReadOn: rating, biggestProblem: "p" })],
  ];
  return JSON.stringify(answers.find(([field]) => fields.includes(field))![1]());
}

function send(res: ServerResponse, model: string, text: string, hang: boolean): void {
  const event = (data: { type: string } & Record<string, unknown>) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  event({
    type: "message_start",
    message: { id: "m", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: INPUT, output_tokens: 1 } },
  });
  if (hang) return;
  setTimeout(() => {
    event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
    event({ type: "content_block_stop", index: 0 });
    event({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: OUTPUT } });
    event({ type: "message_stop" });
    res.end();
  }, delayMs);
}

function start(script: string, args: string[]): { child: ChildProcess; done: Promise<{ code: number | null; out: string }> } {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|BOOK_|HTTPS?_PROXY)/i.test(k)));
  env.ANTHROPIC_API_KEY = "fake-key";
  env.AI_MODE = "claude";
  env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const child = spawn(process.execPath, ["--import", "tsx", join("scripts", `${script}.ts`), ...args], { cwd: project, env });
  children.push(child);
  let out = "";
  child.stdout!.on("data", (d) => (out += d));
  child.stderr!.on("data", (d) => (out += d));
  return { child, done: new Promise((resolve) => child.on("close", (code) => resolve({ code, out }))) };
}

const run = (script: string, args: string[] = []) => start(script, args).done;
const usageFile = () => join(project, "runs", "usage.jsonl");
const rows = () => new Ledger(usageFile(), 25).all();

async function until(check: () => boolean): Promise<void> {
  const end = Date.now() + 15_000;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Finished books, ready to score. */
function books(...ids: string[]): void {
  for (const id of ids) {
    const dir = join(project, "runs", "t", id);
    mkdirSync(dir, { recursive: true });
    const chapters = [{ number: 1, title: "One", text: "It rained all night.", conflicts: [], unapplied: [] }];
    writeFileSync(join(dir, "state.json"), JSON.stringify({ choice: { genre: "thriller", style: "cinematic" }, answers: [], brief: {}, chapters }));
  }
}

describe("US-03.1: the scripts keep every started call on record", () => {
  it("US-03.1: scoring records the other calls in flight when one judge call fails", { timeout: 40_000 }, async () => {
    books("a", "b", "c");
    plan = (_, index) => (index === 0 ? "refuse" : "ok");
    delayMs = 300;
    const { code, out } = await run("score", ["--run", "t"]);

    expect(code, out).toBe(1);
    // Two books read three times each, plus the one refused call.
    expect(seen).toHaveLength(7);
    expect(rows()).toHaveLength(7);
    expect(rows().map((r) => r.stopReason).sort()).toEqual([...Array(6).fill("end_turn"), "failed (HTTP 400)"]);
    expect(readFileSync(join(project, "runs", "t", "summary.md"), "utf8")).toContain("| scoring failed |");
  });

  it("US-03.1: a killed process leaves a row for every started call, and the cap still counts them", { timeout: 40_000 }, async () => {
    books("a", "b", "c");
    plan = () => "hang";
    const { child, done } = start("score", ["--run", "t"]);
    await until(() => seen.length === 3);
    child.kill("SIGKILL");
    await done;

    expect(rows()).toHaveLength(3);
    for (const row of rows()) {
      expect(row).toMatchObject({ role: "judge", model: "claude-opus-5-6", stopReason: "in flight", estimated: true });
      expect(row.costUsd).toBeGreaterThan(0.6);
    }
    const held = new Ledger(usageFile(), 25).spent();
    expect((await run("cost", ["--run", "t"])).out).toContain(`most they could have cost: 3 ($${held.toFixed(4)})`);

    // A cap with no room left above what the dead process holds: nothing more may be sent.
    const again = await run("score", ["--run", "t", "--cap", (held + 0.5).toFixed(2)]);
    expect(again.out).toContain("Spending cap reached");
    expect(seen).toHaveLength(3);
  });

  it("US-03.1: the scripts refuse a cap above the approved $25", { timeout: 40_000 }, async () => {
    books("a");
    for (const cap of ["25.01", "Infinity", "-1", "abc"]) {
      for (const script of ["score", "phase0"]) {
        const { code, out } = await run(script, ["--run", "t", `--cap=${cap}`]);
        expect(code, out).not.toBe(0);
        expect(out).toContain("--cap must be between 0 and 25");
      }
    }
    expect(seen).toHaveLength(0);
  });
});

describe("US-03.2 and US-03.3: a finished 5-chapter test", () => {
  it("US-03.2: the report's total, cost per 10,000 words and cost by role match the calls made", { timeout: 60_000 }, async () => {
    const written = await run("phase0", ["--book", "thriller", "--chapters", "5", "--run", "t"]);
    expect(written.code, written.out).toBe(0);
    const scored = await run("score", ["--run", "t"]);
    expect(scored.code, scored.out).toBe(0);
    const report = (await run("cost", ["--run", "t"])).out;

    // Worked out from what the pretend API was asked, at list prices, without using the log.
    const price = (s: Seen) => (s.model === "claude-haiku-5-5" ? (INPUT * 0.1 + OUTPUT * 0.5) / 1e6 : (INPUT * 4 + OUTPUT * 20) / 1e6);
    const cost = (calls: Seen[]) => calls.reduce((n, s) => n + price(s), 0);
    const state = JSON.parse(readFileSync(join(project, "runs", "t", "thriller", "state.json"), "utf8")) as { chapters: { text: string }[] };
    expect(state.chapters).toHaveLength(5);
    const words = state.chapters.reduce((n, c) => n + c.text.match(/[A-Za-z0-9]+/g)!.length, 0);
    const writing = cost(seen.filter((s) => s.role !== "judge"));

    expect(report).toContain(`Total: **$${cost(seen).toFixed(4)}** over ${seen.length} calls`);
    expect(report).toContain(`| thriller | 5 | ${words} | $${writing.toFixed(4)} |`);
    expect(report).toContain(`$${((writing / words) * 10_000).toFixed(4)}`);
    for (const role of ["interviewer", "architect", "writer", "editor", "memory", "judge"]) {
      const calls = seen.filter((s) => s.role === role);
      const line = report.split("\n").find((l) => l.startsWith(`| ${role} |`))!;
      expect(line.startsWith(`| ${role} | ${calls.length} | ${calls.length * INPUT} |`), line).toBe(true);
      expect(line.endsWith(`| $${cost(calls).toFixed(4)} |`), line).toBe(true);
    }
  });

  it("US-03.3: a process killed after the review does not review or fix that chapter again", { timeout: 60_000 }, async () => {
    let killed = false;
    plan = (request) => (request.role === "memory" && !killed ? "hang" : "ok");
    const args = ["--book", "thriller", "--chapters", "2", "--run", "t"];
    const first = start("phase0", args);
    await until(() => seen.some((s) => s.role === "memory"));
    first.child.kill("SIGKILL");
    await first.done;
    killed = true;
    const second = await run("phase0", args);

    expect(second.out).toContain("Spent in total");
    expect(seen.filter((s) => s.role === "editor")).toHaveLength(2);
    const file = join(project, "runs", "t", "thriller", "state.json");
    expect(existsSync(file)).toBe(true);
    const state = JSON.parse(readFileSync(file, "utf8")) as { chapters: { text: string; applied: number }[] };
    expect(state.chapters).toHaveLength(2);
    for (const chapter of state.chapters) {
      expect(chapter.applied).toBe(1);
      expect(chapter.text.match(/FIXED\./g)).toHaveLength(1);
    }
    // The call the dead process never finished is still on record.
    expect(rows().filter((r) => r.stopReason === "in flight")).toHaveLength(1);
    expect(rows()).toHaveLength(seen.length);
  });
});
