/**
 * Test accounts with the three sample books, on the local database only.
 *
 *   npm run seed    needs "npm run db:start"; safe to run again
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEMO_GENRES, loadDemoBook, type DemoGenre } from "../src/server/ai/demobooks.js";

/** For the local database only, which answers no other computer. */
const PASSWORD = "folio-local-test-1";
const EMAILS = ["writer.one@example.com", "writer.two@example.com"];

/** Romance and thriller both plan 11 chapters, so their 3D books differ by progress alone. */
const PROGRESS: Record<DemoGenre, { approved: number; hoursAgo: number; lastStep: string; lastChapter: number | null }> = {
  thriller: { approved: 2, hoursAgo: 2, lastStep: "writing", lastChapter: 3 },
  romance: { approved: 9, hoursAgo: 72, lastStep: "writing", lastChapter: 10 },
  "self-help": { approved: 0, hoursAgo: 288, lastStep: "blueprint", lastChapter: null },
};

/** The local database's address and secret key, asked for now and never stored or printed. */
function localDatabase(): { url: string; key: string } {
  const cli = fileURLToPath(new URL("../node_modules/supabase/dist/supabase.js", import.meta.url));
  const shown = spawnSync(process.execPath, [cli, "status", "-o", "env"], {
    encoding: "utf8",
    env: { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1" },
  }).stdout ?? "";
  const value = (name: string) => shown.match(new RegExp(`^${name}="([^"]+)"`, "m"))?.[1];
  const url = value("API_URL");
  const key = value("SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error('The local database is not running. Run "npm run db:start" first.');
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
    throw new Error("Refused: test accounts are only created on a database on this computer.");
  }
  return { url, key };
}

function check(what: string, error: { message: string } | null): void {
  if (error) throw new Error(`${what}: ${error.message}`);
}

/** A confirmed account with the test password, whether or not it was there before. */
async function account(db: SupabaseClient, email: string): Promise<string> {
  const made = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (!made.error) return made.data.user.id;
  if (made.error.code !== "email_exists") throw new Error(`Creating ${email}: ${made.error.message}`);
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    check("Listing accounts", error);
    const found = data.users.find((user) => user.email === email);
    if (found) {
      const changed = await db.auth.admin.updateUserById(found.id, { password: PASSWORD, email_confirm: true });
      check(`Resetting ${email}`, changed.error);
      return found.id;
    }
    if (data.users.length === 0) throw new Error(`${email} exists but could not be found.`);
  }
}

/** The same id on every run, so a second run changes the book instead of adding another. */
function bookId(userId: string, genre: string): string {
  const hex = createHash("sha256").update(`folio-seed:${userId}:${genre}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function seedBook(db: SupabaseClient, userId: string, genre: DemoGenre): Promise<void> {
  const { blueprint, plannedChapters } = loadDemoBook(genre);
  const { approved, hoursAgo, lastStep, lastChapter } = PROGRESS[genre];
  const id = bookId(userId, genre);
  const book = await db.from("books").upsert({
    id,
    user_id: userId,
    title: blueprint.titleOptions[0],
    genre,
    planned_chapters: plannedChapters,
    last_step: lastStep,
    last_chapter: lastChapter,
  });
  check(`Saving the ${genre} book`, book.error);
  const chapters = await db.from("chapters").upsert(
    blueprint.chapters.map(({ number, title }) => ({ book_id: id, number, title, approved: number <= approved })),
    { onConflict: "book_id,number" },
  );
  check(`Saving the ${genre} chapters`, chapters.error);
  // Last: saving chapters counts as an edit.
  const updatedAt = new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
  const edited = await db.from("books").update({ updated_at: updatedAt }).eq("id", id);
  check(`Dating the ${genre} book`, edited.error);
}

try {
  const { url, key } = localDatabase();
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  for (const email of EMAILS) {
    const userId = await account(db, email);
    for (const genre of DEMO_GENRES) await seedBook(db, userId, genre);
  }
  console.log(`Each account has the three sample books:\n  ${EMAILS.join("\n  ")}\nPassword for both: ${PASSWORD}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
