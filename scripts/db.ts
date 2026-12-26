/**
 * The local database (Supabase in Docker).
 *
 *   npm run db:start    first time downloads the database images
 *   npm run db:status   addresses and local keys
 *   npm run db:stop
 *
 * Its ports answer only this computer: the local keys and passwords are the same on every
 * installation, so nothing else on the network may reach them.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const NETWORK = "folio-local";
const BINDING = "com.docker.network.bridge.host_binding_ipv4";
const action = process.argv[2];
if (action !== "start" && action !== "status" && action !== "stop") {
  throw new Error("Use: npm run db:start, db:status or db:stop");
}

const docker = (args: string[]) => spawnSync("docker", args, { encoding: "utf8" });

if (docker(["info"]).status !== 0) {
  console.error("Docker is not running. Open Docker Desktop, wait until it says it is running, and try again.");
  process.exit(1);
}

if (action === "start" && docker(["network", "inspect", NETWORK]).status !== 0) {
  const made = docker(["network", "create", "-o", `${BINDING}=127.0.0.1`, NETWORK]);
  if (made.status !== 0) {
    console.error(made.stderr);
    process.exit(1);
  }
}

// A network of this name made some other way would not keep the ports private.
if (action === "start") {
  const bound = docker(["network", "inspect", NETWORK, "--format", `{{index .Options "${BINDING}"}}`]).stdout.trim();
  if (bound !== "127.0.0.1") {
    console.error(`The Docker network "${NETWORK}" would open the database to your network. Remove it (docker network rm ${NETWORK}) and try again.`);
    process.exit(1);
  }
}

const cli = fileURLToPath(new URL("../node_modules/supabase/dist/supabase.js", import.meta.url));
const run = spawnSync(process.execPath, [cli, action, ...(action === "start" ? ["--network-id", NETWORK] : [])], {
  stdio: "inherit",
  env: { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1" },
});
if (action !== "start" || run.status !== 0) process.exit(run.status ?? 1);

// Containers started earlier without this network keep their old, open ports.
const ports = docker(["ps", "--filter", "name=supabase_", "--format", "{{.Names}} {{.Ports}}"]).stdout;
const open = ports.split("\n").filter((line) => /(0\.0\.0\.0|\[?::\]?):\d+->/.test(line));
if (ports.trim() === "" || open.length > 0) {
  spawnSync(process.execPath, [cli, "stop"], { stdio: "inherit" });
  console.error(`Stopped: could not confirm that the database answers only this computer.\n${open.join("\n")}`);
  process.exit(1);
}
console.log("Checked: the database answers only this computer.");
