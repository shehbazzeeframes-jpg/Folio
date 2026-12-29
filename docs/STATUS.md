# Status

Current phase: **1 (design foundation)**. Plan approved. Step 1 (setup) and step 2 (US-04, sign in) are approved and on GitHub. Step 3 (US-05, library) is approved. Now: step 4, automatic checks and merge blocking.

A criterion passes only with evidence: a passing test that names it, a screenshot or a saved output.

## Totals

| not started | building | testing | passed | demo approved | failed | blocked | pending real AI | all |
|---|---|---|---|---|---|---|---|---|
| 64 | 1 | 0 | 0 | 17 | 0 | 1 | 18 | 101 |

## Phase 0 review (2026-12-26)

14 criteria in Phase 0: 8 demo approved, 6 pending real AI, 0 failed.

| Pending real AI | What is still unproven |
|---|---|
| US-01.1 | Chapters follow their plan and contradict no approved fact |
| US-01.2 | A fact from chapter 1 is used correctly in chapter 5 |
| US-01.3 | The right summary, facts and threads are drawn from a chapter |
| US-01.4 | The Editor spots a contradiction |
| US-02.1 | All 20 genre and style pairings give a sample |
| US-02.2 | At least 4 of 5 styles are told apart blind |

| Quality gate | Result |
|---|---|
| Must criteria pass with evidence | 8 of 14; the other 6 need real AI and do not block (owner amendment) |
| Type check and tests | Pass: type check clean, 187/187 tests, run on main |
| Build | No build step yet: there is no app |
| No hex, raw px, stylex.create, heroicons or second UI library | Pass (search of src and scripts) |
| No API key or secret committed | Pass (search of all git history; only .env.example is tracked) |
| Astryx doctor and components, screenshots, keyboard, Playwright | Do not apply: no interface |

Not delivered from the brief's Phase 0, all needing real AI: the 5-chapter runs for romance, thriller and self-help, their scores, and the real cost per 10,000 words. No billed call has ever been made (there is no runs/usage.jsonl).

Known limits: contradictions left open cannot be settled from the command line (US-15.3); the script has no blueprint approval step; keeping a chapter's version replaces one Book Bible entry only; a disputed chapter summary is still sent, marked unsettled; "restart" in US-02.4 means a fresh command until there is a server.

## Demo mode (owner amendment)

| ID | Status | Evidence | Date |
|---|---|---|---|
| DM-1 | demo approved | Real scripts run with keys present send nothing in demo mode; a source check keeps SDK use in one place (tests/demo.test.ts, tests/guard.test.ts). 92/92 tests. Command line only: no app yet. | 2026-12-24 |
| DM-2 | demo approved | The romance, thriller and self-help sample books each play 5 chapters through the real pipeline with interview, blueprint, all 5 style samples, Book Bible, editor suggestions and rewrites; chapters stream with pauses and fail only when asked, then resume (tests/demobooks.test.ts, demoplayer.test.ts, demo-qa.test.ts). 187/187 tests. Command line only: no app yet. | 2026-12-26 |
| DM-3 | building | The label shows in demo mode on every page so far and not in claude mode, at 1440, 768 and 375 px, light and dark (tests/e2e/shell.e2e.ts, qa-engineer; docs/screenshots/setup/). The message about your own idea comes in Phase 2. | 2026-12-26 |
| DM-7 | demo approved | AI_MODE=claude and a key in .env.local are enough (tests/demo.test.ts, pretend API). 92/92 tests. No real key tried. Command line only: no app yet. | 2026-12-24 |

## Phase 0

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-01.1 | pending real AI | With a pretend API, 5 chapters are drafted and approved in order, each sent its own plan; the Editor gets the plan, scene plan and Book Bible and reports departures (tests/review.test.ts, tests/chapters.test.ts). Following the plan and contradicting nothing needs a real model. | 2026-12-24 |
| US-01.2 | pending real AI | A fact and a character note from chapter 1 reach chapter 5's Writer, and the fact its Editor (tests/review.test.ts, tests/chapters.test.ts). A note naming a character by part of their name is kept (tests/bible.test.ts). Using them correctly needs a real model. | 2026-12-26 |
| US-01.3 | pending real AI | Approval adds summary, facts and open threads to the Bible; drafting alone does not, and a failed or capped call changes nothing (tests/review.test.ts, tests/chapters.test.ts). Extracting the right things needs a real model. | 2026-12-24 |
| US-01.4 | pending real AI | Contradictions are never auto-fixed, are shown with both versions, and stay open or follow the author's choice; a correction that cannot be made safely is refused (tests/chapters.test.ts, review.test.ts, bible.test.ts). Detecting them needs a real model. | 2026-12-26 |
| US-02.1 | pending real AI | All 20 pairings pass against a pretend API (tests/samples.test.ts). No real sample yet. 59/59 tests; qa-engineer, code-reviewer and product-analyst checked. | 2026-12-24 |
| US-02.2 | pending real AI | Blind test built and checked against a pretend API (tests/samples.test.ts). No real score yet. | 2026-12-24 |
| US-02.3 | demo approved | Exact file lists in requests and log rows (tests/units.test.ts, tests/samples.test.ts). 59/59 tests; qa-engineer, code-reviewer and product-analyst checked. | 2026-12-24 |
| US-02.4 | demo approved | A genre file added to a copy works with no code change (tests/samples.test.ts). "Restart" is a fresh command until there is a server. 59/59 tests; qa-engineer, code-reviewer and product-analyst checked. | 2026-12-24 |
| US-03.1 | demo approved | tests/cost.test.ts (real SDK, pretend server) and tests/scripts.test.ts (real scripts, incl. a killed process). qa-engineer: pass. Not tried against the live API. | 2026-12-24 |
| US-03.2 | demo approved | tests/scripts.test.ts: a 5-chapter run, scoring and `npm run cost` match figures worked out separately. qa-engineer: pass. The real cost figure is pending real AI. | 2026-12-24 |
| US-03.3 | demo approved | tests/cost.test.ts (5 chapters, and resume) and tests/scripts.test.ts (killed after review). qa-engineer: pass. Fake model. | 2026-12-24 |

## Phase 1

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-04.1 | demo approved | tests/e2e/auth.e2e.ts "US-04.1": sign up, emailed link, sign in, Library. The link itself signs no one in (docs/DECISIONS.md). Final run at 510d030: type check, 187/187 unit tests, 29/29 browser tests. Screenshots in docs/screenshots/US-04/. | 2026-12-26 |
| US-04.2 | demo approved | auth.e2e.ts "US-04.2": unknown email, wrong password and unconfirmed account give the same words and keep the typed email; sign up and reset look alike, also when asked twice quickly. Final run at 510d030: type check, 187/187 unit tests, 29/29 browser tests. Not tested: differences in response time; the database's sign-in limits. | 2026-12-26 |
| US-04.3 | demo approved | auth.e2e.ts "US-04.3": another user and a visitor are refused in the app, at /api/books/[id] and at the database's own API; a session ended by a password reset reads nothing. Final run at 510d030: type check, 187/187 unit tests, 29/29 browser tests. | 2026-12-26 |
| US-04.4 | demo approved | auth.e2e.ts "US-04.4": reset link, new password accepted, old one refused. Final run at 510d030: type check, 187/187 unit tests, 29/29 browser tests. Not tested: a link expiring after an hour (only reused and forged links); real email; keyboard-only reset; other browsers; a screen reader. | 2026-12-26 |
| US-05.1 | demo approved | library.e2e.ts "US-05.1": title, genre, approved of planned, edited time and 3D book; a second account sees none of it. Final run at 77ede91: type check, 187/187 unit tests, 49/49 browser tests, astryx doctor 0 failures. Not tested: a screen reader, other browsers, a real touch device. | 2026-12-29 |
| US-05.2 | demo approved | Owner accepted on 2026-12-29 that one-chapter steps are tiny in books over 30 chapters. 2 against 9 of 11 approved is clearly thicker (19px and 57px on cards); 2px per chapter at 30 planned. By the formula, under 2px above 30 chapters (0.3px at 200), and nothing limits a book's length. | 2026-12-29 |
| US-05.3 | demo approved | library.e2e.ts "US-05.3": 50 books; search ignores capitals and outer spaces; no match repeats the words and can be cleared. | 2026-12-29 |
| US-05.4 | demo approved | library.e2e.ts "US-05.4": centred dialog at 1440, 768 and 375 names the book and says it cannot be undone; Keep and Escape keep it; Delete removes it and its chapters; keyboard; deleting an account that has chapters works. | 2026-12-29 |
| US-05.5 | blocked | The saved place is shown (library.e2e.ts "US-05.5"). Nothing in the app saves one until the writing screens in Phase 3. | 2026-12-29 |
| US-25.1 | demo approved | Fresh copy at 96e4986 following only README.md: install, db:start, app, type check, 187/187 tests and 9/9 browser tests pass, and the database ports answer only this computer (qa-engineer). After the start script's safety fixes (ddd4dc8): type check, 187/187 and 9/9 pass, and start, status, stop, a forced failed start and Ctrl+C behaved as expected on this PC. **Not tested:** a clean computer (Docker, its port setting, images and data were already there), so no first download, first database setup or Docker install; other operating systems; closing the window during a start. | 2026-12-26 |
| US-25.2 | not started | No .github/ and no remote repository. | 2026-12-24 |
| US-25.3 | not started | No secret scanning. .env files are ignored by git. | 2026-12-24 |

## Phase 2

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-06.1 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-06.2 | not started |  | 2026-12-24 |
| US-06.3 | not started |  | 2026-12-24 |
| US-06.4 | not started |  | 2026-12-24 |
| US-06.5 | not started |  | 2026-12-24 |
| US-07.1 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-07.2 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-07.3 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-07.4 | not started |  | 2026-12-24 |
| US-08.1 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-08.2 | not started |  | 2026-12-24 |
| US-08.3 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-08.4 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-09.1 | not started |  | 2026-12-24 |
| US-09.2 | not started |  | 2026-12-24 |
| US-09.3 | not started |  | 2026-12-24 |
| US-09.4 | not started |  | 2026-12-24 |
| US-09.5 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |

## Phase 3

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-10.1 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-10.2 | not started |  | 2026-12-24 |
| US-10.3 | not started |  | 2026-12-24 |
| US-10.4 | not started |  | 2026-12-24 |
| US-10.5 | not started |  | 2026-12-24 |
| US-11.1 | not started |  | 2026-12-24 |
| US-11.2 | not started |  | 2026-12-24 |
| US-11.3 | not started |  | 2026-12-24 |
| US-12.1 | not started |  | 2026-12-24 |
| US-12.2 | not started |  | 2026-12-24 |
| US-12.3 | not started |  | 2026-12-24 |
| US-12.4 | not started |  | 2026-12-24 |
| US-13.1 | not started |  | 2026-12-24 |
| US-13.2 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-13.3 | not started |  | 2026-12-24 |
| US-14.1 | not started |  | 2026-12-24 |
| US-14.2 | not started |  | 2026-12-24 |
| US-14.3 | not started |  | 2026-12-24 |
| US-14.4 | not started |  | 2026-12-24 |
| US-14.5 | not started |  | 2026-12-24 |
| US-15.1 | not started |  | 2026-12-24 |
| US-15.2 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-15.3 | not started |  | 2026-12-24 |

## Phase 4

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-16.1 | not started |  | 2026-12-24 |
| US-16.2 | not started |  | 2026-12-24 |
| US-16.3 | not started |  | 2026-12-24 |
| US-17.1 | not started |  | 2026-12-24 |
| US-17.2 | not started |  | 2026-12-24 |
| US-17.3 | not started |  | 2026-12-24 |
| US-18.1 | not started |  | 2026-12-24 |
| US-18.2 | not started |  | 2026-12-24 |
| US-18.3 | not started |  | 2026-12-24 |
| US-18.4 | not started |  | 2026-12-24 |
| US-18.5 | not started |  | 2026-12-24 |

## Phase 5

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-19.1 | not started |  | 2026-12-24 |
| US-19.2 | not started |  | 2026-12-24 |
| US-19.3 | not started |  | 2026-12-24 |
| US-20.1 | not started |  | 2026-12-24 |
| US-20.2 | not started |  | 2026-12-24 |
| US-20.3 | not started |  | 2026-12-24 |
| US-20.4 | not started |  | 2026-12-24 |
| US-20.5 | not started |  | 2026-12-24 |
| US-21.1 | not started |  | 2026-12-24 |
| US-21.2 | not started |  | 2026-12-24 |
| US-21.3 | not started |  | 2026-12-24 |

## Phase 6

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-22.1 | not started |  | 2026-12-24 |
| US-22.2 | not started |  | 2026-12-24 |
| US-23.1 | not started |  | 2026-12-24 |
| US-23.2 | not started |  | 2026-12-24 |
| US-23.3 | not started |  | 2026-12-24 |
| US-23.4 | not started | Left for later with payments and production deployment (owner). | 2026-12-24 |
| US-24.1 | pending real AI | Not built yet. Proving it needs a real model. | 2026-12-24 |
| US-26.1 | not started | Left for later with payments and production deployment (owner). | 2026-12-24 |
| US-26.2 | not started | Left for later with payments and production deployment (owner). | 2026-12-24 |
| US-26.3 | not started | Left for later with payments and production deployment (owner). | 2026-12-24 |
| US-26.4 | not started |  | 2026-12-24 |
