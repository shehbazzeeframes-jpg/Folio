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
  const made = docker(["network", "create", "-o", "com.docker.network.bridge.host_binding_ipv4=127.0.0.1", NETWORK]);
  if (made.status !== 0) {
    console.error(made.stderr);
    process.exit(1);
  }
}

const cli = fileURLToPath(new URL("../node_modules/supabase/dist/supabase.js", import.meta.url));
const run = spawnSync(process.execPath, [cli, action, ...(action === "start" ? ["--network-id", NETWORK] : [])], {
  stdio: "inherit",
  env: { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1" },
});
process.exit(run.status ?? 1);
