# Decisions

Defaults chosen where the brief left something open (brief section 0, rule 7).

| Date | Decision | Why |
|---|---|---|
| 2026-12-24 | Product name is "Folio" for now | The brief still has the `[PRODUCT NAME]` placeholder and names "Folio" as the fallback |
| 2026-12-24 | Phase 0 plans the whole book and drafts its first 5 chapters | A 5-chapter outline would squeeze the story and hide pacing problems |
| 2026-12-24 | The Editor returns exact replacements, applied in code: serious issues only, one round | Cheaper than rewriting a chapter, and nothing outside the quoted passage can change |
| 2026-12-24 | Server-side refusal fallback is on for Opus calls and every use is logged | A declined scene is retried by another model instead of stopping the book |
| 2026-12-24 | Effort: medium for Writer and Editor, high for Architect and the scorer | Effort is billed as output; raise it only if scores call for it |
| 2026-12-24 | Scores are the middle of 3 blind readings, beside counts done in code | One reading is noisy, and a model grading its own family is lenient |
| 2026-12-24 | Development agents use the main session's model, each with a listed set of tools | The brief names no model; `code-reviewer` gets Read, Grep and Glob only |
| 2026-12-24 | On a story branch, work is committed as it goes and merged after review; the merge message carries the story ID | The brief asks both for review before merge and for a commit per accepted story |
| 2026-12-24 | **Owner's choice:** a contradiction with the Book Bible is shown to the author with both versions and is never auto-fixed. Other serious problems are still fixed once | US-01.4 says neither version is silently chosen |
| 2026-12-24 | AI code moved from `src/ai/` to `src/server/ai/` | Matches the file ownership in brief section 12 |
| 2026-12-24 | A call that fails before any reply is logged at $0. A call that breaks part way is logged with its real input tokens and priced at the most it could have written, marked as an estimate | The API gives output counts only at the end; the spending cap should err high |
| 2026-12-24 | Cost per 10,000 words leaves out scoring calls, and is shown with and without planning | Scoring tests a book; it is not part of writing one |
| 2026-12-24 | One log row per call; automatic retries inside one call are not listed separately | A retried request that got no reply is not billed |
| 2026-12-24 | A row is written before each call and replaced when it ends; calls with fallbacks hold room for both attempts against the cap | A killed process must not lose spending, and a declined attempt can be billed too |
| 2026-12-24 | The cost report counts everything spent under a run name. Use a new `--run` name for a fresh measurement | Money spent on a deleted book was still spent |
| 2026-12-24 | The amount held for a call assumes at most one fallback attempt, at the dearest model allowed | The default fallback route is not published; the docs list the permitted models |
| 2026-12-24 | A usage log with unreadable lines stops spending, except a row cut short by a crash | Counting an unreadable log as $0 would reopen the whole cap |
| 2026-12-24 | US-02.2: the blind reviewer is a fresh model call that judges each sample on its own, so a style may be named twice. It runs 3 times in shuffled order; the middle score counts and all 3 are shown. The owner's own score is reported beside it | Forcing one style per sample makes exactly 4 of 5 impossible |
| 2026-12-24 | US-02.4: "the server restarts" is tested as running a command afresh | There is no server until Phase 1 |
| 2026-12-24 | **Owner's choice:** build the MVP at zero API cost. Demo mode is the default and never calls a paid API; real AI is one setting and a key; free tools and plans only; run locally; payments and production deployment later. See the amendment in PRODUCT_BRIEF.md | Owner's instruction |
| 2026-12-24 | The owner approved the revised plan, including the four defaults below marked "Proposed", except the database, which is still open. In US-02.2 the reviewer sees all five samples in one call and judges each on its own | Owner: "Approve plan" |
| 2026-12-24 | Proposed: the setting is `AI_MODE`. Unset means `demo`; `claude` uses the API; anything else stops with an error. The billed scripts run only in `claude` mode | A typing mistake must not start spending |
| 2026-12-24 | Proposed: in demo mode, AI actions on the user's own words (draft, rewrite, continue) are unavailable and say why. Writing by hand, editing and export work on their own book | Anything else would pass sample text off as theirs |
| 2026-12-24 | Proposed: demo errors are triggered on purpose, not at random | A demo should not fail by surprise, and tests must repeat |
| 2026-12-24 | Proposed: sample chapters of about 1,500 words, and a style sample in all 5 styles (3 were asked for) | Enough to show the screens; 5 lets "search all styles" work |
| 2026-12-24 | Proposed: the database is Supabase run locally (needs WSL2 and Docker Desktop or Podman) | Free, no account or card, and it matches "run locally" |
| 2026-12-24 | The owner's `MASTER_PROMPT.md` is unchanged; the amendment is only in `docs/PRODUCT_BRIEF.md` | The original belongs to the owner |
| 2026-12-24 | US-01.3: `phase0 --review` stops after each chapter and `npm run approve` approves it. Without `--review`, `phase0` approves chapters itself, for the unattended 5-chapter test | The script is a test tool; the app will always ask (US-13) |
| 2026-12-24 | US-01.4: a contradiction nobody has settled stays open in the Book Bible with both versions, and later chapters are told to rely on neither. At approval the author may pick the Bible (the Editor's correction goes into the chapter) or the chapter (the Bible entry is replaced) | Owner's choice: never auto-fixed, never silently chosen |
| 2026-12-24 | US-01.4: conflicts that share a passage or a Book Bible entry must be answered the same way, or all left open | Answering one would settle the other without the author |
| 2026-12-24 | US-01.4: a conflict found by the Memory keeper during approval, or left open, cannot be settled from the command line | Settling later is US-15.3 (Phase 3) |
| 2026-12-24 | US-01.1: when the draft leaves out something from the plan, the Editor quotes the passage it should follow and adds it there, so a serious omission gets the one fix round too | Otherwise it could only be reported |
| 2026-12-26 | **Owner's choice, US-01.4:** only identical corrections are merged; any other two that touch one passage are refused, as is choosing the Book Bible for a contradiction that quotes nothing | Comparing text cannot show that one correction covers another |
| 2026-12-26 | US-01.2: a note about a character goes to them by full name, or by part of it when exactly one character fits; otherwise it is kept as a fact under the name given | Owner asked for notes not to be dropped; nobody is guessed at |
| 2026-12-26 | US-01.4: when the chapter's version is chosen and no old entry can be matched, it is added as a fact and the output says the Book Bible holds both | Owner asked for the message to be true |
| 2026-12-26 | Known limit, US-01.4: if one entry has two contradictions and one quotes nothing, both can only be left open | Found in review; rare, and nothing is lost or settled wrongly |
| 2026-12-26 | DM-2: the sample books are "The South Wall" (romance), "Nine Litres" (thriller) and "Same Time Next Week" (self-help), on new ideas, not the Phase 0 test ideas. Each plans 10 or 11 chapters; 5 are written | Sample text must never be mistaken for the engine's output |
| 2026-12-26 | DM-2: `npm run demo` plays the samples without the API, `.env.local` or the spending log. The run name `demo` is refused by the billed commands | The demo is free and its files stay apart from paid work |
| 2026-12-26 | DM-2: rewrites are saved only for set passages; the editor screen will offer them there, not on any selected text | Demo mode writes no new text |
| 2026-12-26 | Known limit: choosing the chapter's version replaces one Book Bible entry with the quoted sentence; other places that repeat the old detail keep it | From US-01; to revisit with the Book Bible screen (US-15) |
| 2026-12-26 | The owner approved US-01 and DM-2 and asked for the Phase 0 review | Owner: "Approve, review Phase 0" |
| 2026-12-26 | The owner approved Phase 0 and chose Supabase run locally | Owner: "Approve, run locally" |
| 2026-12-26 | Phase 1: email confirmation on; passwords of 8 characters or more; sign-out in the app shell; test books come from a seed command, with no sample button for users | Sensible defaults the stories leave open |
| 2026-12-26 | Phase 1: local Supabase runs without analytics, realtime and edge functions | Saves memory, and Docker need not be opened to the network |
| 2026-12-26 | Browser tests use the Microsoft Edge already on Windows; other systems and CI use Playwright's Chromium | No 400 MB download on a slow network |
| 2026-12-26 | Local database: storage and the Studio screens are also off until needed. Its ports answer only this computer (own Docker network). Supabase's experimental Docker-free mode is not used: it does not support Windows | Default keys and passwords are the same everywhere |
| 2026-12-26 | Two TypeScript settings files: tsconfig.json for the app, tsconfig.node.json for scripts and the engine | Next.js needs its own; the engine keeps Node's stricter rules |
| 2026-12-26 | Light or dark follows the device; there is no switch | No story asks for one |
| 2026-12-26 | The code is published to the owner's public GitHub repository. Commits use the GitHub no-reply address; history was rewritten to it before the first push | Owner: "Hide email, push". Public also allows free merge blocking (US-25) |
| 2026-12-26 | `db:start` tests with an empty container that ports stay on this computer, and refuses otherwise. The first real start was open to the network for a few minutes: Docker Desktop ignored the private network's setting. It held no data and was stopped | The local database's password is the same on every installation |
| 2026-12-26 | The database check reads Docker's own list of open ports first, then tries the network addresses. So it also works without a network connection. On this PC that list matched Windows both when the ports were open and when private | Refusing to run offline would block normal local work |
| 2026-12-26 | The confirmation link confirms the email but signs no one in; the person then signs in | Tested: a stranger who registered someone else's email first kept a working password after the owner confirmed. A password reset removes them completely |
| 2026-12-26 | `db:start` writes the local database's address and public key to `supabase/.temp/folio.env`, which the app reads when `.env.local` does not set them | No copying of keys by hand on this PC; the folder is never committed |
| 2026-12-26 | Before hosting: require the current password to change a password, set `APP_URL`, copy the sign-in settings and email templates to the hosted project, and revisit sign-in rate limits (all requests come from the app server) and mail scanners using up one-time links | Found in the US-04 review; none applies on one PC |
| 2026-12-26 | A broken emailed link opened while signed in just shows the library; a notice comes with the error states in Phase 5. So does its own wording for a good link refused because of too many tries, which now reads as expired | Harmless, and not in the happy flow |
| 2026-12-26 | The database rules also require the sign-in session to still exist. Every later table with user data, storage bucket or privileged function needs the same rule, from US-05 on | Without it, a signed-out or reset session could read books for up to an hour |
| 2026-12-26 | Each approved chapter adds 60px divided by the planned chapters to a book's thickness: 2px or more up to 30 chapters, less for longer books | **Accepted by the owner on 2026-12-29:** in books over 30 chapters one-chapter steps may be tiny; US-05.2 counts as met, and book length gets no limit |
| 2026-12-29 | A header can still say signed in after the session ended elsewhere, until the next full load; handled with the error states in Phase 5 | Links now move between pages without reloading |
| 2026-12-24 | **Open, needed before the real run:** does a contradiction that is correctly reported still fail US-01.1? Proposed: yes, the 5-chapter run passes only if neither the Editor nor a human read finds one | US-01.4 covers how one is handled; US-01.1 asks that none happen |
