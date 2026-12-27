import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const DEFAULT_GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
const MAX_RATE_LIMIT_RETRIES = 4;
const RETRY_BUFFER_MS = 500;
const MAX_RETRY_WAIT_MS = 60_000;

export function parseRetryAfterMs(
  retryAfterHeader: string | null,
  body: string,
  attempt: number,
): number {
  let baseMs: number | null = null;

  if (retryAfterHeader) {
    const seconds = Number.parseFloat(retryAfterHeader.trim());
    if (Number.isFinite(seconds) && seconds >= 0) {
      baseMs = Math.ceil(seconds * 1000);
    }
  }

  if (baseMs === null) {
    const match = body.match(/try again in\s+(\d+(?:\.\d+)?)\s*(ms|s)/i);
    if (match) {
      const value = Number.parseFloat(match[1]);
      const unit = match[2].toLowerCase();
      if (Number.isFinite(value) && value >= 0) {
        baseMs = Math.ceil(unit === 'ms' ? value : value * 1000);
      }
    }
  }

  if (baseMs === null) {
    baseMs = 5_000 * 2 ** attempt;
  }

  return Math.min(MAX_RETRY_WAIT_MS, Math.max(RETRY_BUFFER_MS, baseMs + RETRY_BUFFER_MS));
}

/** Thin wrapper around Groq's chat completions API. No business logic here. */
@Injectable()
export class GroqClient implements OnModuleInit {
  private readonly logger = new Logger(GroqClient.name);

  onModuleInit(): void {
    if (!this.isConfigured()) {
      this.logger.error(
        'GROQ_API_KEY is not set in environment/.env — audits will fail during the explain step.',
      );
    }
  }

  get apiKey(): string | undefined {
    return process.env.GROQ_API_KEY?.trim() || undefined;
  }

  get model(): string {
    return process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
  }

  get apiUrl(): string {
    return process.env.GROQ_API_URL?.trim() || DEFAULT_GROQ_API_URL;
  }

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Sends messages and returns the parsed JSON object from the model (or null if empty). */
  async chatJson(messages: ChatMessage[], temperature = 0.2): Promise<unknown> {
    const apiKey = this.apiKey;
    if (!apiKey) throw new Error('GROQ_API_KEY is not set');

    for (let attempt = 0; ; attempt++) {
      const response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          temperature,
          response_format: { type: 'json_object' },
          messages,
        }),
      });

      if (response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
        const body = await response.text();
        const waitMs = parseRetryAfterMs(
          response.headers.get('retry-after'),
          body,
          attempt,
        );
        this.logger.warn(
          `Groq rate-limited (429); waiting ${waitMs}ms before retry ${attempt + 1}/${MAX_RATE_LIMIT_RETRIES}`,
        );
        await this.sleep(waitMs);
        continue;
      }

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Groq HTTP ${response.status}: ${body.slice(0, 300)}`);
      }

      const json = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = json.choices?.[0]?.message?.content;
      if (!content) {
        this.logger.warn('Groq returned empty content');
        return null;
      }
      return JSON.parse(content);
    }
  }
}
