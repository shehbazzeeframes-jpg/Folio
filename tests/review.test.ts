/** US-01, end to end: `phase0 --review` and `approve` as real processes against a pretend API. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Issue } from "../src/server/ai/schemas.js";
import { draftText, passage, Pretend, type Fault } from "./pretend.js";

let api: Pretend;
beforeEach(async () => {
  api = new Pretend();
  await api.open();
});
afterEach(() => api.close());

const draftArgs = ["--book", "thriller", "--run", "t", "--review"];
const approveArgs = ["--book", "thriller", "--run", "t"];
const draft = () => api.run("phase0", draftArgs);
const approve = (...more: string[]) => api.run("approve", [...approveArgs, ...more]);

const contradiction = (contradicts: string, replacement: string, quote = passage): Issue => ({
  type: "continuity",
  severity: "serious",
  quote,
  contradicts,
  problem: "p",
  replacement,
});
const DEAD = contradiction("The doctor is dead", "A stranger waved from the door.");
const BROTHER = contradiction("Nasreen has no brother", "a neighbour, waved", "her brother, waved");

describe("US-01.1 to US-01.3: five chapters, reviewed and approved one at a time", () => {
  it("US-01.1, US-01.2, US-01.3: each follows its own plan, carries chapter 1's facts, and nothing is paid twice", { timeout: 120_000 }, async () => {
    for (let n = 1; n <= 5; n++) {
      const before = api.seen.length;
      const drafted = await draft();
      expect(drafted.code, drafted.out).toBe(0);
      expect(drafted.out).toContain(`Chapter ${n}, "T${n}", is waiting for your approval.`);
      // Chapter 1 also pays for the interview, brief and blueprint.
      const chapterCalls = api.rolesSince(before).slice(n === 1 ? 7 : 0);
      expect(chapterCalls).toEqual(["architect", "writer", "editor"]);
      expect(api.state().chapters).toHaveLength(n - 1);
      expect(api.state().bible!.chapterSummaries).toHaveLength(n - 1);

      const atApproval = api.seen.length;
      const approved = await approve();
      expect(approved.code, approved.out).toBe(0);
      expect(approved.out).toContain(`Chapter ${n}, "T${n}", is approved.`);
      expect(api.rolesSince(atApproval)).toEqual(["memory"]);
      const bible = api.state().bible!;
      expect(bible.chapterSummaries.map((s) => s.summary)).toEqual(Array.from({ length: n }, (_, i) => `SUMMARY-${i + 1}.`));
      expect(bible.facts).toContain(`FACT-${n}.`);
      expect(bible.openThreads).toContain(`THREAD-${n}`);
    }

    for (let n = 1; n <= 5; n++) {
      for (const role of ["writer", "editor"] as const) {
        const calls = api.seen.filter((s) => s.role === role && s.chapter === n);
        expect(calls, `${role} chapter ${n}`).toHaveLength(1);
        expect(calls[0]!.prompt).toContain(`PLAN-${n}.`);
      }
    }
    const fifth = api.seen.find((s) => s.role === "writer" && s.chapter === 5)!.prompt;
    expect(fifth).toContain("- FACT-1.");
    expect(fifth).toContain("After chapter 1: Nasreen is left-handed");
    for (let n = 1; n <= 4; n++) expect(fifth).toContain(`${n}. T${n}: SUMMARY-${n}.`);
    const manuscript = readFileSync(join(api.dir(), "manuscript.md"), "utf8");
    expect(manuscript.match(/^## \d\. T\d$/gm)).toEqual(["## 1. T1", "## 2. T2", "## 3. T3", "## 4. T4", "## 5. T5"]);
  });
});

describe("US-01.3: only approval approves", () => {
  it("US-01.3: no later run, with or without --review, approves a chapter left waiting", { timeout: 60_000 }, async () => {
    await draft();
    const before = api.seen.length;
    for (const args of [draftArgs, ["--book", "thriller", "--run", "t"], ["--book", "thriller", "--run", "t", "--chapters", "3"]]) {
      const again = await api.run("phase0", args);
      expect(again.code, again.out).toBe(0);
      expect(again.out).toContain("is waiting for your approval");
    }
    expect(api.seen).toHaveLength(before);
    expect(api.state().chapters).toEqual([]);
    expect(api.state().bible!.chapterSummaries).toEqual([]);
    expect(existsSync(join(api.dir(), "bible.json"))).toBe(false);
  });

  it.each(["http", "refusal", "garbage"] satisfies Fault[])(
    "US-01.3: a memory call that fails (%s) changes nothing, and the retry pays only for the memory call",
    { timeout: 60_000 },
    async (fault) => {
      api.issues = () => [DEAD];
      await draft();
      const waiting = api.stateText();
      const before = api.seen.length;
      api.fault = (r) => (r.role === "memory" ? fault : "ok");

      const failed = await approve("--choose", "1=bible");
      expect(failed.code, failed.out).toBe(1);
      expect(failed.out).toContain("The chapter is still waiting and the Book Bible is unchanged");
      expect(api.stateText()).toBe(waiting);
      expect(existsSync(join(api.dir(), "bible.json"))).toBe(false);
      expect(readFileSync(join(api.dir(), "chapter-1.md"), "utf8")).toContain(passage);

      api.fault = () => "ok";
      const failedCalls = api.seen.length;
      const retried = await approve("--choose", "1=bible");
      expect(retried.code, retried.out).toBe(0);
      expect(api.rolesSince(failedCalls)).toEqual(["memory"]);
      expect(api.rolesSince(before).every((r) => r === "memory")).toBe(true);
      expect(api.state().chapters).toHaveLength(1);
    },
  );

  it("US-01.3: approval stopped by the spending cap makes no call and leaves the chapter waiting", { timeout: 60_000 }, async () => {
    await draft();
    const waiting = api.stateText();
    const before = api.seen.length;
    const capped = await approve("--cap", "0.001");
    expect(capped.code, capped.out).toBe(1);
    expect(capped.out).toContain("Spending cap reached");
    expect(api.seen).toHaveLength(before);
    expect(api.stateText()).toBe(waiting);
  });
});

describe("US-01.4: what the author is shown and can choose", () => {
  it("US-01.4: both versions and a working approve command are shown, and a bad --choose costs and changes nothing", { timeout: 90_000 }, async () => {
    api.issues = () => [DEAD];
    const drafted = await draft();
    expect(drafted.out).toContain("Conflict 1 with the Book Bible");
    expect(drafted.out).toContain("Book Bible: The doctor is dead");
    expect(drafted.out).toContain(`Chapter:    ${passage}`);
    expect(drafted.out).toContain("Choosing bible changes the passage to: A stranger waved from the door.");
    expect(drafted.out).toContain("a conflict you do not choose stays open");
    expect(api.state().awaiting!.text).toBe(draftText(1));

    const waiting = api.stateText();
    const before = api.seen.length;
    for (const choose of ["", "1", "1=Bible", "0=bible", "01=bible", "2=chapter", "1=bible,", "1=bible,1=chapter", "1=bible;2=chapter"]) {
      const bad = await approve("--choose", choose);
      expect(bad.code, `--choose "${choose}": ${bad.out}`).not.toBe(0);
    }
    expect(api.seen).toHaveLength(before);
    expect(api.stateText()).toBe(waiting);

    const command = /^\s+npm run approve -- (.+?)\s*$/m.exec(drafted.out)![1]!;
    const approved = await api.run("approve", command.split(" "));
    expect(approved.code, approved.out).toBe(0);
    expect(approved.out).toContain("open, neither version chosen");
    expect(approved.out).toContain("Book Bible: The doctor is dead");
    expect(approved.out).toContain(`Chapter:    ${passage}`);
    expect(api.state().chapters[0]!.text).toBe(draftText(1));
    expect(api.state().bible!.conflicts).toMatchObject([{ chapter: 1, existing: "The doctor is dead", incoming: passage }]);

    api.issues = () => [];
    await draft();
    const next = api.seen.find((s) => s.role === "writer" && s.chapter === 2)!.prompt;
    expect(next).toContain("neither version is decided, and neither may be relied on");
    expect(next).toContain(`One version: The doctor is dead Other version: ${passage}`);
    expect(next).not.toContain("- The doctor is dead");
  });

  it("US-01.4: --choose \"1=bible,2=chapter\" settles two separate passages, one each way", { timeout: 60_000 }, async () => {
    api.issues = () => [DEAD, contradiction("Monday", "It was Monday.", "Rain kept falling on the roof.")];
    await draft();
    const approved = await approve("--choose", "1=bible,2=chapter");
    expect(approved.code, approved.out).toBe(0);
    const { chapters, bible } = api.state();
    expect(chapters[0]!.text).toBe("Chapter 1 opens. A stranger waved from the door. Rain kept falling on the roof.");
    expect(bible!.facts).toContain("The doctor is dead");
    expect(bible!.timeline).toEqual(["Rain kept falling on the roof."]);
    expect(bible!.conflicts).toEqual([]);
    expect(approved.out).toContain("settled, the Book Bible version was kept");
    expect(approved.out).toContain("settled, the chapter version was kept");
  });

  it("US-01.4: a conflict first found by the Memory keeper is shown with both versions and stays open", { timeout: 60_000 }, async () => {
    api.memory = () => ({ conflicts: [{ existing: "The doctor is dead", incoming: "The doctor is alive" }] });
    await draft();
    const approved = await approve();
    expect(approved.code, approved.out).toBe(0);
    expect(approved.out).toContain("Conflict 1 with the Book Bible (open, neither version chosen)");
    expect(approved.out).toContain("Book Bible: The doctor is dead");
    expect(approved.out).toContain("Chapter:    The doctor is alive");
    expect(api.state().bible!.facts).toContain("The doctor is dead");
    expect(api.state().bible!.facts).not.toContain("The doctor is alive");
  });

  it("US-01.4: without --review the chapter is approved with the conflict open and both versions shown", { timeout: 60_000 }, async () => {
    api.issues = () => [DEAD];
    const run = await api.run("phase0", ["--book", "thriller", "--run", "t", "--chapters", "1"]);
    expect(run.code, run.out).toBe(0);
    expect(run.out).toContain("open, neither version chosen");
    expect(run.out).toContain("Book Bible: The doctor is dead");
    expect(run.out).toContain(`Chapter:    ${passage}`);
    expect(api.state().chapters[0]!.text).toBe(draftText(1));
  });
});

describe("US-01.4: one passage that contradicts two Book Bible entries", () => {
  // Choosing differently for each must not leave the Bible stating a passage that the chapter lost.
  it.each(["1=bible,2=chapter", "1=chapter,2=bible"])(
    "US-01.4: --choose \"%s\" does not put a passage into the Bible that is no longer in the chapter",
    { timeout: 60_000 },
    async (choose) => {
      api.issues = () => [DEAD, BROTHER];
      await draft();
      const result = await approve("--choose", choose);
      // Refusing the choice would be fine too: then there is no approved chapter to check.
      const { chapters, bible } = api.state();
      if (!chapters.length) return expect(result.code, result.out).not.toBe(0);
      const kept = choose.startsWith("1=chapter") ? passage : BROTHER.quote;
      if (!chapters[0]!.text.includes(kept)) expect(bible!.facts, chapters[0]!.text).not.toContain(kept);
    },
  );
});
