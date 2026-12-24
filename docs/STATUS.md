# Status

Current phase: **0 (writing engine)**. US-03 approved by the owner. US-02 is being built; US-01 follows.

A criterion passes only with evidence: a passing test that names it, a screenshot or a saved output.

## Totals

| not started | building | testing | passed | demo approved | failed | blocked | all |
|---|---|---|---|---|---|---|---|
| 87 | 6 | 0 | 0 | 3 | 1 | 0 | 97 |

## Phase 0

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-01.1 | building | 5-chapter pipeline runs with a fake model (tests/pipeline.test.ts). The Editor is not given the chapter plan, so plan-following is unchecked. No real run. | 2026-12-24 |
| US-01.2 | building | Fixed facts are sent with every draft. No test seeds a fact in chapter 1 and checks chapter 5. No real run. | 2026-12-24 |
| US-01.3 | building | Summary, facts and threads are recorded (src/server/ai/bible.ts); the test checks summaries only. No approval step: the script accepts every chapter. | 2026-12-24 |
| US-01.4 | failed | A contradiction marked serious is rewritten to match the Bible and not reported as a conflict. A differently worded conflicting fact is stored beside the old one. | 2026-12-24 |
| US-02.1 | building | 8 of 20 combinations fail: fantasy and minimal files are missing. No sample command. | 2026-12-24 |
| US-02.2 | not started | No blind style test exists. | 2026-12-24 |
| US-02.3 | building | The loader picks files by step (tests/units.test.ts). The list is never written to the log. | 2026-12-24 |
| US-02.4 | building | Files are read by name from ai/book-master/. Nothing lists the available genres, and no test adds a new one. | 2026-12-24 |
| US-03.1 | demo approved | tests/cost.test.ts (real SDK, pretend server) and tests/scripts.test.ts (real scripts, incl. a killed process). qa-engineer: pass. Not tried against the live API. | 2026-12-24 |
| US-03.2 | demo approved | tests/scripts.test.ts: a 5-chapter run, scoring and `npm run cost` match figures worked out separately. qa-engineer: pass. Pretend API, so no real cost figure yet. | 2026-12-24 |
| US-03.3 | demo approved | tests/cost.test.ts (5 chapters, and resume) and tests/scripts.test.ts (killed after review). qa-engineer: pass. Fake model. | 2026-12-24 |

## Phase 1

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-04.1 | not started |  | 2026-12-24 |
| US-04.2 | not started |  | 2026-12-24 |
| US-04.3 | not started |  | 2026-12-24 |
| US-04.4 | not started |  | 2026-12-24 |
| US-05.1 | not started |  | 2026-12-24 |
| US-05.2 | not started |  | 2026-12-24 |
| US-05.3 | not started |  | 2026-12-24 |
| US-05.4 | not started |  | 2026-12-24 |
| US-05.5 | not started |  | 2026-12-24 |
| US-25.1 | not started | No README. | 2026-12-24 |
| US-25.2 | not started | No .github/ and no remote repository. | 2026-12-24 |
| US-25.3 | not started | No secret scanning. .env files are ignored by git. | 2026-12-24 |

## Phase 2

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-06.1 | not started |  | 2026-12-24 |
| US-06.2 | not started |  | 2026-12-24 |
| US-06.3 | not started |  | 2026-12-24 |
| US-06.4 | not started |  | 2026-12-24 |
| US-06.5 | not started |  | 2026-12-24 |
| US-07.1 | not started |  | 2026-12-24 |
| US-07.2 | not started |  | 2026-12-24 |
| US-07.3 | not started |  | 2026-12-24 |
| US-07.4 | not started |  | 2026-12-24 |
| US-08.1 | not started |  | 2026-12-24 |
| US-08.2 | not started |  | 2026-12-24 |
| US-08.3 | not started |  | 2026-12-24 |
| US-08.4 | not started |  | 2026-12-24 |
| US-09.1 | not started |  | 2026-12-24 |
| US-09.2 | not started |  | 2026-12-24 |
| US-09.3 | not started |  | 2026-12-24 |
| US-09.4 | not started |  | 2026-12-24 |
| US-09.5 | not started |  | 2026-12-24 |

## Phase 3

| ID | Status | Evidence | Date |
|---|---|---|---|
| US-10.1 | not started |  | 2026-12-24 |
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
| US-13.2 | not started |  | 2026-12-24 |
| US-13.3 | not started |  | 2026-12-24 |
| US-14.1 | not started |  | 2026-12-24 |
| US-14.2 | not started |  | 2026-12-24 |
| US-14.3 | not started |  | 2026-12-24 |
| US-14.4 | not started |  | 2026-12-24 |
| US-14.5 | not started |  | 2026-12-24 |
| US-15.1 | not started |  | 2026-12-24 |
| US-15.2 | not started |  | 2026-12-24 |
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
| US-23.4 | not started |  | 2026-12-24 |
| US-24.1 | not started |  | 2026-12-24 |
| US-26.1 | not started |  | 2026-12-24 |
| US-26.2 | not started |  | 2026-12-24 |
| US-26.3 | not started |  | 2026-12-24 |
| US-26.4 | not started |  | 2026-12-24 |
