/**
 * The local database (Supabase in Docker).
 *
 *   npm run db:start    first time downloads the database images
 *   npm run db:status   addresses and local keys
 *   npm run db:stop
 *
 * The local keys and passwords are the same on every installation, so the database must answer
 * only this computer. Docker Desktop publishes ports to the whole network unless its own setting
 * says otherwise, so that is tested: first with an empty container, then on the database's ports.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";

const NETWORK = "folio-local";
/** A small mail catcher the database stack uses anyway; here it stands in as an empty container. */
const PROBE = "public.ecr.aws/supabase/mailpit:v1.31.3";
const action = process.argv[2];
if (action !== "start" && action !== "status" && action !== "stop") {
  throw new Error("Use: npm run db:start, db:status or db:stop");
}

/** project_id in supabase/config.jsonc: the database's containers end with it. */
const PROJECT = "Folio";

const HOW_TO_FIX = `In Docker Desktop, open Settings, then Resources, then Network,
set "Port binding behavior" to "Localhost only", apply, and run "npm run db:start" again.`;

// Ctrl+C must not leave an unchecked database behind; a closed window is only best effort. This
// works because package.json runs this file in node itself: the tsx command would kill it mid-step.
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"] as const) process.on(signal, () => (interrupted = true));
/** Lets a signal that arrived during a command be seen, and gives up if one did. */
async function carryOn(): Promise<void> {
  await new Promise(setImmediate);
  if (interrupted) throw new Error("Interrupted.");
}

const docker = (args: string[]) => spawnSync("docker", args, { encoding: "utf8" });

/** This project's running containers and their published ports, as Docker lists them. */
function containers(): string[] {
  const listed = docker(["ps", "--format", "{{.Names}}|{{.Ports}}"]);
  if (listed.status !== 0) throw new Error("Could not ask Docker what is running.");
  return listed.stdout
    .split("\n")
    .map((line) => line.split("|"))
    .filter(([name]) => name?.startsWith("supabase_") && name.endsWith(`_${PROJECT}`))
    .map(([, ports]) => ports ?? "");
}

/** A port published on every network interface, as Docker writes it. */
const EVERYWHERE = /(^|[ ,])(0\.0\.0\.0|\[::\]|::):\d+/;

const answers = (port: number, host: string) =>
  new Promise<boolean>((done) => {
    const socket = connect({ port, host, timeout: 1500 });
    const finish = (yes: boolean) => {
      socket.destroy();
      done(yes);
    };
    socket.on("connect", () => finish(true)).on("error", () => finish(false)).on("timeout", () => finish(false));
  });

/**
 * Throws if other computers could reach these ports. Docker's own list of bindings is checked
 * first, which also works offline; then each port is tried on this computer's network addresses.
 */
async function checkPrivate(bindings: string[], ports: number[]): Promise<void> {
  if (ports.length === 0) throw new Error("Could not find the ports to check.");
  if (bindings.some((line) => EVERYWHERE.test(line))) {
    throw new Error(`Docker would open the database to your network. ${HOW_TO_FIX}`);
  }
  const outside = Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((a) => !a.internal && !a.address.startsWith("fe80"))
    .map((a) => a.address);
  for (const port of ports) {
    // The port must work on this computer first, or finding it closed outside would prove nothing.
    let up = false;
    for (let tries = 0; tries < 20 && !up; tries++) {
      await carryOn();
      up = await answers(port, "127.0.0.1");
      if (!up) await new Promise((wait) => setTimeout(wait, 500));
    }
    if (!up) throw new Error(`Could not check port ${port}: it does not answer on this computer.`);
    if ((await Promise.all(outside.map((host) => answers(port, host)))).some(Boolean)) {
      throw new Error(`Port ${port} answers on your network. ${HOW_TO_FIX}`);
    }
  }
}

async function checkDatabase(): Promise<void> {
  const bindings = containers();
  const ports = bindings.flatMap((line) => [...line.matchAll(/:(\d+)->/g)].map((m) => Number(m[1])));
  await checkPrivate(bindings, [...new Set(ports)]);
}

/** Publishes a port of an empty container, to see what Docker does before the database is there. */
async function probe(): Promise<void> {
  const name = "folio-probe";
  docker(["rm", "-f", name]);
  try {
    const made = docker(["run", "-d", "--rm", "--name", name, "--network", NETWORK, "-p", "8025", PROBE]);
    if (made.status !== 0) throw new Error(made.stderr);
    const bindings = docker(["port", name, "8025/tcp"]).stdout.trim().split("\n");
    await checkPrivate(bindings, [Number(bindings[0]?.trim().split(":").pop())].filter(Boolean));
  } finally {
    docker(["rm", "-f", name]);
  }
}

/** The CLI sends usage data unless told not to. */
const QUIET = { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1" };
const cli = fileURLToPath(new URL("../node_modules/supabase/dist/supabase.js", import.meta.url));
const supabase = (args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], {
    stdio: "inherit",
    env: QUIET,
  }).status ?? 1;

/** Notes the database's address and public key where the app looks for them (see src/server/db). */
function writeAppSettings(): void {
  const shown = spawnSync(process.execPath, [cli, "status", "-o", "env"], { encoding: "utf8", env: QUIET }).stdout ?? "";
  const value = (name: string) => shown.match(new RegExp(`^${name}="([^"]+)"`, "m"))?.[1];
  const url = value("API_URL");
  const key = value("ANON_KEY");
  if (!url || !key) throw new Error("Could not read the database's address and key.");
  const folder = new URL("../supabase/.temp/", import.meta.url);
  mkdirSync(folder, { recursive: true });
  writeFileSync(new URL("folio.env", folder), `SUPABASE_URL=${url}\nSUPABASE_ANON_KEY=${key}\n`);
}

/** Stops the database after a problem, and says only what is true about the result. */
function stopAfter(error: unknown): Error {
  const why = error instanceof Error ? error.message : String(error);
  try {
    supabase(["stop"]);
    if (containers().length === 0) return new Error(`${why}\nNothing was left running.`);
  } catch {
    // Falls through to the warning.
  }
  return new Error(`${why}\nThe database may still be running: quit Docker Desktop now.`);
}

/** Runs a step, and stops the database if anything goes wrong or it is interrupted. */
async function guarded(work: () => Promise<void>): Promise<void> {
  try {
    await work();
    await carryOn();
  } catch (error) {
    throw stopAfter(error);
  }
}

const start = () =>
  guarded(async () => {
    if (docker(["network", "inspect", NETWORK]).status !== 0) {
      const made = docker(["network", "create", "-o", "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", NETWORK]);
      if (made.status !== 0) throw new Error(made.stderr);
    }
    await carryOn();
    await probe();
    await carryOn();
    if (supabase(["start", "--network-id", NETWORK]) !== 0) throw new Error("The database did not start.");
    await carryOn();
    // Containers left from an earlier start keep the ports they had then, so look at the real ones.
    await checkDatabase();
    writeAppSettings();
    console.log("Checked: the database answers only this computer.");
  });

/** Shows the addresses, and checks again: Docker's setting can change after a start. */
async function status(): Promise<void> {
  process.exitCode = supabase(["status"]);
  if (containers().length > 0) await guarded(checkDatabase);
}

if (docker(["info"]).status !== 0) {
  console.error("Docker is not running. Open Docker Desktop, wait until it says it is running, and try again.");
  process.exit(1);
}

try {
  if (action === "start") await start();
  else if (action === "status") await status();
  else process.exitCode = supabase(["stop"]);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
