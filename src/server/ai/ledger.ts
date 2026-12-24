import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Role } from "./models.js";

/** One row per API call: the shape the ai_usage table will take. */
export interface UsageRecord {
  /** Joins the row written before a call to the one written after it. */
  id?: string;
  at: string;
  run: string;
  step: string;
  /** The skill files sent with the call. Missing on rows written before this was logged. */
  files?: string[];
  role: Role;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  stopReason: string;
  /** A fallback model answered because the requested one declined. */
  fallback: boolean;
  /** The real cost is not known, so this is the most it could have been. */
  estimated: boolean;
}

export class BudgetExceededError extends Error {
  constructor(spent: number, next: number, cap: number) {
    super(
      `Spending cap reached: $${spent.toFixed(2)} spent or in flight, ` +
        `next call could cost $${next.toFixed(2)}, cap is $${cap.toFixed(2)}.`,
    );
    this.name = "BudgetExceededError";
  }
}

/**
 * Append-only spending log shared by every run, so the cap covers reruns too.
 * A later row with the same id replaces the earlier one when read.
 * Safe for parallel calls inside one process; do not run two processes at once.
 */
export class Ledger {
  private records: UsageRecord[] = [];
  /** Lines that could not be read, usually one cut short when a process was killed. */
  damaged = 0;
  /** Damaged lines that are not simply cut short. Spending so far is unknown while there are any. */
  private unreadable = 0;
  private needsNewline = false;

  constructor(
    private readonly file: string,
    readonly capUsd: number,
  ) {
    if (!existsSync(file)) return;
    const content = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    this.needsNewline = content !== "" && !content.endsWith("\n");
    for (const line of content.split("\n")) {
      if (!line.trim()) continue;
      try {
        this.keep(JSON.parse(line) as UsageRecord);
      } catch {
        this.damaged++;
        // A row cut short is safe to pass over: the row written before its call still counts.
        if (!line.startsWith('{"') || line.trimEnd().endsWith("}")) this.unreadable++;
      }
    }
  }

  spent(): number {
    return this.records.reduce((sum, r) => sum + r.costUsd, 0);
  }

  all(run?: string): UsageRecord[] {
    return run ? this.records.filter((r) => r.run === run) : [...this.records];
  }

  /**
   * Call before spending. Refuses a call that could pass the cap, then logs it at the most it
   * could cost, so it still counts if the process dies. Returns the function that settles it.
   */
  open(pending: UsageRecord): (settled: UsageRecord) => void {
    if (this.unreadable) {
      throw new Error(
        `${this.unreadable} lines in ${this.file} cannot be read, so spending so far is unknown. Repair the file first.`,
      );
    }
    if (this.spent() + pending.costUsd > this.capUsd) {
      throw new BudgetExceededError(this.spent(), pending.costUsd, this.capUsd);
    }
    const id = randomUUID();
    this.add({ ...pending, id });
    return (settled) => this.add({ ...settled, id });
  }

  add(record: UsageRecord): void {
    mkdirSync(dirname(this.file), { recursive: true });
    appendFileSync(this.file, `${this.needsNewline ? "\n" : ""}${JSON.stringify(record)}\n`);
    this.needsNewline = false;
    this.keep(record);
  }

  private keep(record: UsageRecord): void {
    const at = record.id ? this.records.findIndex((r) => r.id === record.id) : -1;
    if (at === -1) this.records.push(record);
    else this.records[at] = record;
  }
}
