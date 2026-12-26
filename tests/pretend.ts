/**
 * A throwaway copy of the project and a pretend API on this machine, so that the real
 * commands can be run as separate processes with a fake key. Nothing is billed.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BookState } from "../src/server/ai/pipeline.js";
import type { BibleUpdate, Issue } from "../src/server/ai/schemas.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

export type Role = "interviewer" | "architect" | "writer" | "editor" | "memory";
export interface Seen {
  role: Role;
  /** The chapter the request is about, or 0. */
  chapter: number;
  prompt: string;
}
/** How the pretend API treats a request: answer it, HTTP 400, a model refusal, or a reply that is not the data asked for. */
export type Fault = "ok" | "http" | "refusal" | "garbage";

export const passage = "The doctor, her brother, waved from the door.";
export const draftText = (n: number) => `Chapter ${n} opens. ${passage} Rain kept falling on the roof.`;

export class Pretend {
  seen: Seen[] = [];
  fault: (request: Seen) => Fault = () => "ok";
  /** What the Editor reports for a chapter. */
  issues: (chapter: number) => Issue[] = () => [];
  /** Changes to what the Memory keeper records for a chapter. */
  memory: (chapter: number) => Partial<BibleUpdate> = () => ({});
  facts = ["The doctor is dead", "Nasreen has no brother"];

  private project = "";
  private server!: Server;
  private children: ChildProcess[] = [];

  async open(): Promise<void> {
    this.project = mkdtempSync(join(tmpdir(), "folio-qa-"));
    for (const part of ["src", "scripts", "ai", "fixtures", "package.json"]) {
      cpSync(join(REPO, part), join(this.project, part), { recursive: true });
    }
    symlinkSync(join(REPO, "node_modules"), join(this.project, "node_modules"), "junction");
    this.server = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => this.answer(raw, res));
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
  }

  async close(): Promise<void> {
    for (const child of this.children) if (child.exitCode === null) child.kill("SIGKILL");
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
    // Remove the link itself first, so the real node_modules can never be followed and deleted.
    unlinkSync(join(this.project, "node_modules"));
    rmSync(this.project, { recursive: true, force: true, maxRetries: 5 });
  }

  run(script: "phase0" | "approve" | "demo", args: string[]): Promise<{ code: number | null; out: string }> {
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC|BOOK_|AI_|HTTPS?_PROXY)/i.test(k)));
    env.ANTHROPIC_API_KEY = "fake-key";
    env.AI_MODE = "claude";
    env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    const child = spawn(process.execPath, ["--import", "tsx", join("scripts", `${script}.ts`), ...args], { cwd: this.project, env });
    this.children.push(child);
    let out = "";
    child.stdout!.on("data", (d) => (out += d));
    child.stderr!.on("data", (d) => (out += d));
    return new Promise((resolve) => child.on("close", (code) => resolve({ code, out })));
  }

  dir = (run = "t", book = "thriller") => join(this.project, "runs", run, book);
  stateText = () => readFileSync(join(this.dir(), "state.json"), "utf8");
  state = () => JSON.parse(this.stateText()) as BookState;
  /** The roles asked since `from` requests had been seen. */
  rolesSince = (from: number) => this.seen.slice(from).map((s) => s.role);

  private answer(raw: string, res: ServerResponse): void {
    const body = JSON.parse(raw) as {
      model: string;
      messages: { content: string | { text?: string }[] }[];
      output_config?: { format?: { schema: { properties: object } } };
    };
    const prompt = body.messages.map((m) => (typeof m.content === "string" ? m.content : m.content.map((b) => b.text ?? "").join("\n"))).join("\n");
    const fields = Object.keys(body.output_config?.format?.schema.properties ?? {});
    const role: Role = !fields.length
      ? "writer"
      : fields.includes("issues")
        ? "editor"
        : fields.includes("summary")
          ? "memory"
          : fields.includes("titleOptions") || fields.includes("scenes")
            ? "architect"
            : "interviewer";
    const chapter = Number(/## (?:Chapter|Draft of chapter|Approved chapter) (\d+)/.exec(prompt)?.[1] ?? 0);
    const request: Seen = { role, chapter, prompt };
    this.seen.push(request);

    const fault = this.fault(request);
    if (fault === "http") {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no" } }));
      return;
    }
    const text = fault === "garbage" ? "not the data" : role === "writer" ? draftText(chapter) : JSON.stringify(this.data(fields, chapter));
    send(res, body.model, text, fault === "refusal" ? "refusal" : "end_turn");
  }

  private data(fields: string[], n: number): object {
    if (fields.includes("suggestions")) return { topic: "tone", question: "What tone?", suggestions: ["a", "b", "c"] };
    if (fields.includes("premise")) {
      return { workingTitle: "W", premise: "P", reader: "R", pointOfView: "third", tense: "past", tone: "calm", mustInclude: [], avoid: [], otherIdeas: [] };
    }
    if (fields.includes("titleOptions")) {
      return {
        titleOptions: ["T"],
        promise: "p",
        theme: "t",
        characters: [{ name: "Nasreen Qureshi", role: "lead", voice: "dry", look: "tired", goal: "sleep", relationships: "" }],
        places: [],
        keyTopics: [],
        timeline: ["Monday"],
        facts: this.facts,
        glossary: [],
        chapters: Array.from({ length: 24 }, (_, i) => ({ number: i + 1, title: `T${i + 1}`, purpose: "p", plan: `PLAN-${i + 1}.`, change: "c" })),
      };
    }
    if (fields.includes("scenes")) return { scenes: [{ goal: "g", setting: "s", people: ["Nasreen"], change: "c", targetWords: 500 }] };
    if (fields.includes("issues")) return { issues: this.issues(n) };
    return {
      summary: `SUMMARY-${n}.`,
      newFacts: [`FACT-${n}.`],
      newCharacters: [],
      characterNotes: n === 1 ? [{ name: "Nasreen Qureshi", note: "Nasreen is left-handed" }] : [],
      newPlaces: [],
      timeline: [],
      threadsOpened: [`THREAD-${n}`],
      threadsClosed: [],
      newTerms: [],
      conflicts: [],
      ...this.memory(n),
    };
  }
}

function send(res: ServerResponse, model: string, text: string, stop: string): void {
  const event = (data: { type: string } & Record<string, unknown>) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  event({
    type: "message_start",
    message: { id: "m", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } },
  });
  event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
  event({ type: "content_block_stop", index: 0 });
  event({ type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 50 } });
  event({ type: "message_stop" });
  res.end();
}
