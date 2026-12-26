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

const HOW_TO_FIX = `Nothing was left running. In Docker Desktop, open Settings, then Resources, then Network,
set the port binding behaviour to localhost only, apply, and run "npm run db:start" again.`;

const docker = (args: string[]) => spawnSync("docker", args, { encoding: "utf8" });

const answers = (port: number, host: string) =>
  new Promise<boolean>((done) => {
    const socket = connect({ port, host, timeout: 1500 });
    const finish = (yes: boolean) => {
      socket.destroy();
      done(yes);
    };
    socket.on("connect", () => finish(true)).on("error", () => finish(false)).on("timeout", () => finish(false));
  });

/** The ports that also answer on this computer's network addresses, where other computers can reach them. */
async function openPorts(ports: number[]): Promise<number[]> {
  const outside = Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((a) => !a.internal && !a.address.startsWith("fe80"))
    .map((a) => a.address);
  const open: number[] = [];
  for (const port of ports) {
    // The port must work on this computer first, or finding it closed outside would prove nothing.
    let up = false;
    for (let tries = 0; tries < 20 && !up; tries++) {
      up = await answers(port, "127.0.0.1");
      if (!up) await new Promise((wait) => setTimeout(wait, 500));
    }
    if (!up) throw new Error(`Could not check port ${port}: it does not answer on this computer.`);
    if ((await Promise.all(outside.map((host) => answers(port, host)))).some(Boolean)) open.push(port);
  }
  return open;
}

async function probe(): Promise<void> {
  const made = docker(["run", "-d", "--rm", "--network", NETWORK, "-p", "8025", PROBE]);
  if (made.status !== 0) throw new Error(made.stderr);
  const id = made.stdout.trim();
  try {
    const port = Number(docker(["port", id, "8025/tcp"]).stdout.split("\n")[0]?.trim().split(":").pop());
    if ((await openPorts([port])).length > 0) {
      throw new Error(`Docker would open the database to your network, so it was not started. ${HOW_TO_FIX}`);
    }
  } finally {
    docker(["rm", "-f", id]);
  }
}

const cli = fileURLToPath(new URL("../node_modules/supabase/dist/supabase.js", import.meta.url));
const supabase = (args: string[]) =>
  spawnSync(process.execPath, [cli, ...args], {
    stdio: "inherit",
    env: { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1" },
  }).status ?? 1;

async function start(): Promise<void> {
  if (docker(["network", "inspect", NETWORK]).status !== 0) {
    const made = docker(["network", "create", "-o", "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", NETWORK]);
    if (made.status !== 0) throw new Error(made.stderr);
  }
  await probe();
  const status = supabase(["start", "--network-id", NETWORK]);
  if (status !== 0) process.exit(status);

  // Containers left from an earlier start keep the ports they had then, so look at the real ones.
  try {
    const listed = docker(["ps", "--filter", "name=supabase_", "--format", "{{.Ports}}"]).stdout;
    const ports = [...new Set([...listed.matchAll(/:(\d+)->/g)].map((m) => Number(m[1])))];
    if (ports.length === 0) throw new Error("Could not find the database's ports to check them.");
    const open = await openPorts(ports);
    if (open.length > 0) throw new Error(`Ports ${open.join(", ")} were open to your network. ${HOW_TO_FIX}`);
  } catch (error) {
    supabase(["stop"]);
    throw error;
  }
  console.log("Checked: the database answers only this computer.");
}

if (docker(["info"]).status !== 0) {
  console.error("Docker is not running. Open Docker Desktop, wait until it says it is running, and try again.");
  process.exit(1);
}

try {
  if (action === "start") await start();
  else process.exitCode = supabase([action]);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
