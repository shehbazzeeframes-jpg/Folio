// Server only: this module reads the API key from the environment.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { Ledger, type UsageRecord } from "./ledger.js";
import { RefusalError, type Llm, type LlmRequest } from "./llm.js";
import { roleSettings } from "./models.js";
import { costUsd, worstCaseUsd, type Tokens } from "./pricing.js";

type Message = Anthropic.Beta.BetaMessage;
type OutputFormat = Anthropic.Beta.BetaOutputConfig["format"];

/** Models that accept the server-side fallbacks parameter. */
const HAS_FALLBACK = /^claude-(opus-5|sonnet-5-[56]|fable-5)/;

class BadOutputError extends Error {}

export class AnthropicLlm implements Llm {
  constructor(
    private readonly ledger: Ledger,
    private readonly run: string,
    private readonly client = new Anthropic({ maxRetries: 4 }),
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
    const release = this.ledger.reserve(estimate);
    let started = false;
    let billed = false;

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
      stream.on("streamEvent", (event) => {
        if (event.type === "message_start") started = true;
      });
      if (request.onText) stream.on("text", (delta) => request.onText?.(delta));

      const message = await stream.finalMessage();
      this.record(request, model, message);
      billed = true;
      return readText(request, message);
    } catch (error) {
      // A stream that had started is billed even if it broke, so count the worst case.
      if (started && !billed) {
        this.ledger.add(this.row(request, model, estimate, { stopReason: "interrupted", estimated: true }));
      }
      throw error;
    } finally {
      release();
    }
  }

  private record(request: LlmRequest, requested: string, message: Message): void {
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
    this.ledger.add(
      this.row(request, message.model, cost, {
        inputTokens: total.input,
        outputTokens: total.output,
        cachedTokens: total.read,
        cacheWriteTokens: total.write5m + total.write1h,
        stopReason: message.stop_reason ?? "unknown",
        fallback: attempts.some((i) => i.type === "fallback_message"),
      }),
    );
  }

  private row(request: LlmRequest, model: string, cost: number, extra: Partial<UsageRecord>): UsageRecord {
    return {
      at: new Date().toISOString(),
      run: this.run,
      step: request.step,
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
