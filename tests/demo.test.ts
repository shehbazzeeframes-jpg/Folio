/**
 * DM-1 and DM-7, end to end. The real scripts run as separate processes in a throwaway copy of the
 * project, with fake keys and a pretend API on this machine. A preload in each process records every
 * network attempt and blocks anything that is not this machine, so nothing can be billed.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Ledger } from "../src/server/ai/ledger.js";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

const TRAP = `
import { appendFileSync } from "node:fs";
import net from "node:net";
const log = (line) => appendFileSync(process.env.OUTBOUND_LOG, line + "\\n");
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  log("fetch " + url.href);
  if (url.hostname !== "127.0.0.1") return Promise.reject(new Error("blocked by the test"));
  return realFetch(input, init);
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const port = typeof first === "object" ? first.port : first;
  const host = typeof first === "object" ? first.host : args[1];
  if (Number.isInteger(Number(port)) && port !== undefined) {
    log("socket " + host + ":" + port);
    if (host !== "127.0.0.1") throw new Error("blocked by the test");
  }
  return connect.apply(this, args);
};
`;

/** The billed commands, in every form that reaches the AI. */
const BILLED: [string, string[]][] = [
  ["phase0", []],
  ["phase0", ["--idea", "A baker finds a map.", "--genre", "thriller", "--style", "minimal", "--chapters", "1"]],
  ["score", ["--run", "t"]],
  ["samples", []],
  ["samples", ["--genre", "thriller", "--style", "minimal"]],
  ["samples", ["--check", "thriller"]],
];

let project: string;
let server: Server;
let children: ChildProcess[];
let requests: IncomingHttpHeaders[];
let base: string;

beforeEach(async () => {
  project = mkdtempSync(join(tmpdir(), "folio-dm-"));
  for (const part of ["src", "scripts", "ai", "fixtures", "package.json", ".env.example"]) {
    cpSync(join(REPO, part), join(project, part), { recursive: true });
  }
  symlinkSync(join(REPO, "node_modules"), join(project, "node_modules"), "junction");
  writeFileSync(join(project, "trap.mjs"), TRAP);
  // A finished book, so that scoring has something it would pay to read.
  mkdirSync(join(project, "runs", "t", "a"), { recursive: true });
  const chapters = [{ number: 1, title: "One", text: "It rained all night.", conflicts: [], unapplied: [] }];
  writeFileSync(
    join(project, "runs", "t", "a", "state.json"),
    JSON.stringify({ choice: { genre: "thriller", style: "cinematic" }, answers: [], brief: {}, chapters }),
  );
  children = [];
  requests = [];
  server = createServer((req, res) => {
    requests.push(req.headers);
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      const event = (data: { type: string } & Record<string, unknown>) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
      const usage = { input_tokens: 10, output_tokens: 1 };
      event({ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage } });
      event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "It rained on the roof." } });
      event({ type: "content_block_stop", index: 0 });
      event({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } });
      event({ type: "message_stop" });
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const child of children) if (child.exitCode === null) child.kill("SIGKILL");
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  // Remove the link itself first, so the real node_modules can never be followed and deleted.
  unlinkSync(join(project, "node_modules"));
  rmSync(project, { recursive: true, force: true, maxRetries: 5 });
});

const envLocal = (content: string) => writeFileSync(join(project, ".env.local"), content);
const outboundLog = () => join(project, "outbound.log");
const outbound = () => (existsSync(outboundLog()) ? readFileSync(outboundLog(), "utf8").trim().split("\n") : []);

/** Runs a script with only the given AI settings in its environment. */
function run(script: string, args: string[], shell: Record<string, string> = {}): Promise<{ code: number | null; out: string }> {
  const inherited = Object.entries(process.env).filter(([k]) => !/^(AI_MODE|ANTHROPIC|BOOK_|HTTPS?_PROXY|NODE_OPTIONS)/i.test(k));
  const env = { ...Object.fromEntries(inherited), ANTHROPIC_BASE_URL: base, OUTBOUND_LOG: outboundLog(), ...shell };
  const node = ["--import", pathToFileURL(join(project, "trap.mjs")).href, "--import", "tsx"];
  const child = spawn(process.execPath, [...node, join("scripts", `${script}.ts`), ...args], { cwd: project, env });
  children.push(child);
  let out = "";
  child.stdout!.on("data", (d) => (out += d));
  child.stderr!.on("data", (d) => (out += d));
  return new Promise((resolve) => child.on("close", (code) => resolve({ code, out })));
}

/** Every billed command stops without a request, a network attempt, or a file written. */
async function expectNothingSent(shell: Record<string, string>, message: string): Promise<void> {
  const results = await Promise.all(BILLED.map(([script, args]) => run(script, args, shell)));
  for (const [i, { code, out }] of results.entries()) {
    const command = `${BILLED[i]![0]} ${BILLED[i]![1].join(" ")}`;
    expect(code, `${command}\n${out}`).toBe(1);
    expect(out, command).toContain(message);
  }
  expect(requests).toEqual([]);
  expect(outbound()).toEqual([]);
  expect(readdirSync(join(project, "runs"))).toEqual(["t"]);
  expect(readdirSync(join(project, "runs", "t"))).toEqual(["a"]);
  expect(readdirSync(join(project, "runs", "t", "a"))).toEqual(["state.json"]);
}

const KEYS = { ANTHROPIC_API_KEY: "fake-key", ANTHROPIC_AUTH_TOKEN: "fake-token" };
const KEY_LINES = "ANTHROPIC_API_KEY=fake-key\nANTHROPIC_AUTH_TOKEN=fake-token\n";

describe("DM-1: in demo mode the billed scripts send nothing, even with a key", () => {
  it.each<[string, Record<string, string>, string | null]>([
    ["keys in the shell, AI_MODE unset", KEYS, null],
    ["keys in the shell, AI_MODE empty", { ...KEYS, AI_MODE: "" }, null],
    ["keys in the shell, AI_MODE=demo", { ...KEYS, AI_MODE: "demo" }, null],
    ["only an auth token in the shell", { ANTHROPIC_AUTH_TOKEN: "fake-token" }, null],
    ["keys in .env.local, no AI_MODE", {}, KEY_LINES],
    ["keys in .env.local, AI_MODE empty", {}, `AI_MODE=\n${KEY_LINES}`],
    ["keys in .env.local, AI_MODE=demo", {}, `AI_MODE=demo\n${KEY_LINES}`],
    ["keys in both, no AI_MODE", KEYS, KEY_LINES],
    ["shell demo wins over .env.local claude", { AI_MODE: "demo" }, `AI_MODE=claude\n${KEY_LINES}`],
    ["an empty shell AI_MODE wins over .env.local claude", { ...KEYS, AI_MODE: "" }, `AI_MODE=claude\n${KEY_LINES}`],
  ])("DM-1: %s", { timeout: 90_000 }, async (_, shell, file) => {
    if (file !== null) envLocal(file);
    await expectNothingSent(shell, "Demo mode: this command uses the real, billed AI, so it did nothing");
  });

  it("DM-1: a mistyped AI_MODE in the shell stops every billed script", { timeout: 90_000 }, async () => {
    await expectNothingSent({ ...KEYS, AI_MODE: "Claude" }, 'AI_MODE must be "demo" or "claude", not "Claude"');
  });

  it("DM-1: a mistyped AI_MODE in .env.local stops every billed script", { timeout: 90_000 }, async () => {
    envLocal(`AI_MODE=live\n${KEY_LINES}`);
    await expectNothingSent({}, 'AI_MODE must be "demo" or "claude", not "live"');
  });

  it("DM-1: approve does nothing in demo mode, even with a key", { timeout: 60_000 }, async () => {
    const { code, out } = await run("approve", ["--book", "a", "--run", "t"], KEYS);
    expect(code, out).toBe(1);
    expect(out).toContain("Demo mode: this command uses the real, billed AI, so it did nothing");
    expect(requests).toEqual([]);
    expect(outbound()).toEqual([]);
    expect(readdirSync(join(project, "runs", "t", "a"))).toEqual(["state.json"]);
  });

  it("DM-1: samples --list and cost still work, and send nothing", { timeout: 60_000 }, async () => {
    envLocal(KEY_LINES);
    const row = { at: "2026-12-24T00:00:00.000Z", run: "t/a", step: "s", role: "writer", model: "claude-opus-5-6", inputTokens: 1, outputTokens: 1, cachedTokens: 0, cacheWriteTokens: 0, costUsd: 0.5, stopReason: "end_turn", fallback: false, estimated: false };
    writeFileSync(join(project, "runs", "usage.jsonl"), `${JSON.stringify(row)}\n`);
    for (const shell of [{}, KEYS, { AI_MODE: "demo" }]) {
      const list = await run("samples", ["--list"], shell);
      expect(list.code, list.out).toBe(0);
      expect(list.out).toContain("Genres: ");
      const cost = await run("cost", ["--run", "t"], shell);
      expect(cost.code, cost.out).toBe(0);
      expect(cost.out).toContain("$0.5000");
    }
    expect(requests).toEqual([]);
    expect(outbound()).toEqual([]);
  });
});

/** One sample: a single call. */
const ONE: [string, string[]] = ["samples", ["--genre", "romance", "--style", "minimal"]];

/** The SDK may put the key in either header. */
const keySent = (h: IncomingHttpHeaders) => h["x-api-key"] ?? h.authorization?.replace(/^Bearer /, "");

/** The run made its one call to the pretend API with this key and logged it. */
function expectOneCall({ code, out }: { code: number | null; out: string }, key: string): void {
  expect(code, out).toBe(0);
  expect(requests).toHaveLength(1);
  expect(keySent(requests[0]!)).toBe(key);
  // The same trap that sees nothing in demo mode does see this.
  expect(outbound()).toContain(`fetch ${base}/v1/messages`);
  expect(new Ledger(join(project, "runs", "usage.jsonl"), 25).all()).toHaveLength(1);
}

describe("DM-7: switching to real AI needs only a key and one setting", () => {
  it.each([
    ["LF", "\n"],
    ["Windows CRLF", "\r\n"],
  ])("DM-7: the two lines in .env.local are enough (%s line endings)", { timeout: 60_000 }, async (_, newline) => {
    envLocal(["AI_MODE=claude", "ANTHROPIC_API_KEY=key-from-file", ""].join(newline));
    expectOneCall(await run(...ONE), "key-from-file");
  });

  it("DM-7: a byte-order mark, as PowerShell saves it, does not hide the setting", { timeout: 60_000 }, async () => {
    envLocal("\uFEFFAI_MODE=claude\r\nANTHROPIC_API_KEY=key-from-file\r\n");
    expectOneCall(await run(...ONE), "key-from-file");
  });

  it("DM-7: .env.example, copied with its two values filled in, is enough", { timeout: 60_000 }, async () => {
    const example = readFileSync(join(project, ".env.example"), "utf8");
    const filled = example.replace(/^# AI_MODE=claude$/m, "AI_MODE=claude").replace("your-key-here", "key-from-example");
    expect(filled).toMatch(/^AI_MODE=claude\r?$/m);
    expect(filled).toContain("ANTHROPIC_API_KEY=key-from-example");
    envLocal(filled);
    expectOneCall(await run(...ONE), "key-from-example");
  });

  it("DM-7: the same two values in the shell are enough, with no .env.local", { timeout: 60_000 }, async () => {
    expectOneCall(await run(...ONE, { AI_MODE: "claude", ANTHROPIC_API_KEY: "key-from-shell" }), "key-from-shell");
  });

  it("DM-7: the shell wins over .env.local, for the setting and the key", { timeout: 60_000 }, async () => {
    envLocal("AI_MODE=demo\nANTHROPIC_API_KEY=key-from-file\n");
    expectOneCall(await run(...ONE, { AI_MODE: "claude", ANTHROPIC_API_KEY: "key-from-shell" }), "key-from-shell");
  });

  it("DM-7: the same two lines switch on every billed script", { timeout: 90_000 }, async () => {
    envLocal("AI_MODE=claude\nANTHROPIC_API_KEY=key-from-file\n");
    for (const [script, args] of BILLED) {
      const before = requests.length;
      // A sample already on disk is not asked for again.
      if (args[0] === "--genre") rmSync(join(project, "runs", "samples", "thriller", "thriller__minimal.md"), { force: true });
      const { out } = await run(script, args);
      expect(out, script).not.toContain("Demo mode");
      // The pretend replies are not real books, so only the sending is checked here.
      expect(requests.length, `${script} ${args.join(" ")}\n${out}`).toBeGreaterThan(before);
    }
    expect(requests.every((h) => keySent(h) === "key-from-file")).toBe(true);
  });

  it("DM-7: with the setting but the example's placeholder key, nothing is sent", { timeout: 90_000 }, async () => {
    envLocal("AI_MODE=claude\nANTHROPIC_API_KEY=your-key-here\n");
    await expectNothingSent({}, "No API key");
  });
});
