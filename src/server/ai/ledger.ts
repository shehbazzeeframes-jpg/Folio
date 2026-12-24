import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Role } from "./models.js";

/** One row per API call: the shape the ai_usage table will take. */
export interface UsageRecord {
  at: string;
  run: string;
  step: string;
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
  /** The call failed part way, so cost is the pre-call worst case. */
  estimated: boolean;
}

export class BudgetExceededError extends Error {
  constructor(spent: number, reserved: number, next: number, cap: number) {
    super(
      `Spending cap reached: $${spent.toFixed(2)} spent, $${reserved.toFixed(2)} in flight, ` +
        `next call could cost $${next.toFixed(2)}, cap is $${cap.toFixed(2)}.`,
    );
    this.name = "BudgetExceededError";
  }
}

/**
 * Append-only spending log shared by every run, so the cap covers reruns too.
 * Safe for parallel calls inside one process; do not run two processes at once.
 */
export class Ledger {
  private records: UsageRecord[] = [];
  private reserved = 0;

  constructor(
    private readonly file: string,
    readonly capUsd: number,
  ) {
    if (existsSync(file)) {
      this.records = readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as UsageRecord);
    }
  }

  spent(): number {
    return this.records.reduce((sum, r) => sum + r.costUsd, 0);
  }

  all(run?: string): UsageRecord[] {
    return run ? this.records.filter((r) => r.run === run) : [...this.records];
  }

  /** Holds money for a call before it is made. Returns a function that lets it go. */
  reserve(estimateUsd: number): () => void {
    if (this.spent() + this.reserved + estimateUsd > this.capUsd) {
      throw new BudgetExceededError(this.spent(), this.reserved, estimateUsd, this.capUsd);
    }
    this.reserved += estimateUsd;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.reserved -= estimateUsd;
    };
  }

  add(record: UsageRecord): void {
    mkdirSync(dirname(this.file), { recursive: true });
    appendFileSync(this.file, JSON.stringify(record) + "\n");
    this.records.push(record);
  }
}
