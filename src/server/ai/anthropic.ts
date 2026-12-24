// Server only: this module reads the API key from the environment.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { Ledger, type UsageRecord } from "./ledger.js";
import { RefusalError, type Llm, type LlmRequest } from "./llm.js";
import { aiMode } from "./mode.js";
import { roleSettings } from "./models.js";
import { costUsd, dearestFallback, worstCaseUsd, type Tokens } from "./pricing.js";

type Message = Anthropic.Beta.BetaMessage;
type OutputFormat = Anthropic.Beta.BetaOutputConfig["format"];

/** Models that accept the server-side fallbacks parameter. */
const HAS_FALLBACK = /^claude-(opus-5|sonnet-5-[56]|fable-5)/;

class BadOutputError extends Error {}

/** The one place a billed client is made. Passing a client of your own skips this check: that is for tests only. */
function paidClient(): Anthropic {
  if (aiMode() !== "claude") throw new Error("Demo mode never calls the paid API. Set AI_MODE=claude to use it.");
  return new Anthropic({ maxRetries: 4 });
}

export class AnthropicLlm implements Llm {
  constructor(
    private readonly ledger: Ledger,
    private readonly run: string,
    private readonly client = paidClient(),
  ) {}

  async text(request: LlmRequest): Promise<string> {
    return this.call(request, null);
  }

  async json<T>(request: LlmRequest, schema: z.ZodType<T>): Promise<T> {
    const { type, schema: jsonSchema } = zodOutputFormat(schema);
    const format = { type, schema: jsonSchema } as OutputFormat;
    for (let attempt = 1; ; attempt++) {
      try {
        const raw = await this.call(request, format);
        const parsed = schema.safeParse(safeJson(raw));
        if (parsed.success) return parsed.data;
        throw new BadOutputError(`"${request.step}" returned data that does not fit the schema: ${parsed.error.message}`);
      } catch (error) {
        if (!(error instanceof BadOutputError) || attempt >= 2) throw error;
      }
    }
  }

  private async call(request: LlmRequest, format: OutputFormat | null): Promise<string> {
    const { model, effort, maxTokens } = roleSettings(request.role);
    const promptChars =
      request.system.length + request.blocks.reduce((n, b) => n + b.text.length, 0) + (format ? JSON.stringify(format).length : 0);
    const estimate = worstCaseUsd(model, promptChars, maxTokens);
    // With fallbacks a declined attempt can be billed as well as the one that answers.
    const hold = HAS_FALLBACK.test(model) ? estimate + worstCaseUsd(dearestFallback(model), promptChars, maxTokens) : estimate;
    const settle = this.ledger.open(this.row(request, model, hold, { stopReason: "in flight", estimated: true }));
    // What has arrived so far, so a broken call can still be logged with its tokens.
    let reply: Message | undefined;
    let started = false;
    let recorded = false;

    try {
      const stream = this.client.beta.messages.stream({
        model,
        max_tokens: maxTokens,
        system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
        messages: [
          {
            role: "user",
            content: request.blocks.map((b) => ({
              type: "text" as const,
              text: b.text,
              ...(b.cache ? { cache_control: { type: "ephemeral" as const } } : {}),
            })),
          },
        ],
        output_config: { effort, ...(format ? { format } : {}) },
        ...(HAS_FALLBACK.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      });
      stream.on("streamEvent", (event, snapshot) => {
        if (event.type === "message_start") started = true;
        reply = snapshot;
      });
      if (request.onText) stream.on("text", (delta) => request.onText?.(delta));

      const message = await stream.finalMessage();
      settle(this.answered(request, model, message));
      recorded = true;
      return readText(request, message);
    } catch (error) {
      // Every call gets a row, including one that failed.
      if (!recorded) {
        settle(started ? this.interrupted(request, model, maxTokens, estimate, reply) : this.failed(request, model, error));
      }
      throw error;
    }
  }

  /** No reply ever started, so there is nothing to bill. */
  private failed(request: LlmRequest, model: string, error: unknown): UsageRecord {
    const status = error instanceof Anthropic.APIError ? error.status : undefined;
    const reason = status ? `HTTP ${status}` : error instanceof Error ? error.constructor.name : "unknown";
    // Without a status from the API we cannot be sure the request never arrived.
    return this.row(request, model, 0, { stopReason: `failed (${reason})`, estimated: !status });
  }

  /**
   * A reply that broke part way is still billed. Input tokens arrived with its first event;
   * output is only known from the last one, so the cost is a ceiling: the most this call could write.
   */
  private interrupted(
    request: LlmRequest,
    model: string,
    maxTokens: number,
    estimate: number,
    reply: Message | undefined,
  ): UsageRecord {
    const extra = { stopReason: "interrupted", estimated: true };
    if (!reply?.usage) return this.row(request, model, estimate, extra);
    const input = reply.usage.input_tokens;
    const written = reply.usage.cache_creation_input_tokens ?? 0;
    const read = reply.usage.cache_read_input_tokens ?? 0;
    const text = reply.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    let cost = costUsd(reply.model, { input, write5m: written, write1h: 0, read, output: maxTokens });
    // A fallback had taken over, so the attempt that declined is billed too.
    const fellBack = reply.content.some((b) => b.type === "fallback");
    if (fellBack) cost += estimate;
    return this.row(request, reply.model, cost, {
      ...extra,
      fallback: fellBack,
      inputTokens: input,
      cacheWriteTokens: written,
      cachedTokens: read,
      outputTokens: Math.max(reply.usage.output_tokens, Math.ceil(text.length / 4)),
    });
  }

  private answered(request: LlmRequest, requested: string, message: Message): UsageRecord {
    const usage = message.usage;
    const attempts = (usage.iterations ?? []).filter((i) => i.type === "message" || i.type === "fallback_message");
    const parts = attempts.length ? attempts : [{ ...usage, model: message.model }];
    let cost = 0;
    const total: Tokens = { input: 0, write5m: 0, write1h: 0, read: 0, output: 0 };
    for (const part of parts) {
      const writes1h = part.cache_creation?.ephemeral_1h_input_tokens ?? 0;
      const tokens: Tokens = {
        input: part.input_tokens,
        write5m: (part.cache_creation_input_tokens ?? 0) - writes1h,
        write1h: writes1h,
        read: part.cache_read_input_tokens ?? 0,
        output: part.output_tokens,
      };
      cost += costUsd(part.model ?? requested, tokens);
      for (const key of Object.keys(total) as (keyof Tokens)[]) total[key] += tokens[key];
    }
    return this.row(request, message.model, cost, {
      inputTokens: total.input,
      outputTokens: total.output,
      cachedTokens: total.read,
      cacheWriteTokens: total.write5m + total.write1h,
      stopReason: message.stop_reason ?? "unknown",
      fallback: attempts.some((i) => i.type === "fallback_message"),
    });
  }

  private row(request: LlmRequest, model: string, cost: number, extra: Partial<UsageRecord>): UsageRecord {
    return {
      at: new Date().toISOString(),
      run: this.run,
      step: request.step,
      files: request.files,
      role: request.role,
      model,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      cacheWriteTokens: 0,
      costUsd: cost,
      stopReason: "unknown",
      fallback: false,
      estimated: false,
      ...extra,
    };
  }
}

function readText(request: LlmRequest, message: Message): string {
  switch (message.stop_reason) {
    case "end_turn":
      break;
    case "refusal": {
      const details = message.stop_details?.type === "refusal" ? message.stop_details : null;
      throw new RefusalError(request.step, details?.category ?? "unspecified", details?.explanation ?? "");
    }
    case "schema_enforcement_failed":
      throw new BadOutputError(`"${request.step}" did not match its schema.`);
    case "max_tokens":
      throw new Error(`"${request.step}" hit its output ceiling and was cut off.`);
    default:
      throw new Error(`"${request.step}" stopped unexpectedly (${message.stop_reason}).`);
  }
  const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  if (!text.trim()) throw new BadOutputError(`"${request.step}" returned no text.`);
  return text;
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new BadOutputError("The reply was not valid JSON.");
  }
}
