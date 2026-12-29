const TRANSIENT_PRISMA_CODES = new Set(['P1001', 'P1002', 'P1017', 'P2024']);

const TRANSIENT_MESSAGE_PATTERN =
  /can't reach database server|server has closed the connection|connection (reset|closed|terminated)|timed out/i;

export interface PrismaRetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function isTransientPrismaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const code =
    'code' in error && typeof error.code === 'string' ? error.code : undefined;

  if (code) {
    if (TRANSIENT_PRISMA_CODES.has(code)) {
      return true;
    }
    if (code.startsWith('P')) {
      return false;
    }
  }

  if (error instanceof Error) {
    if (error.name === 'PrismaClientInitializationError') {
      return true;
    }
    if (TRANSIENT_MESSAGE_PATTERN.test(error.message)) {
      return true;
    }
  }

  return false;
}

export async function withPrismaRetry<T>(
  operation: () => Promise<T>,
  options: PrismaRetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, options.attempts ?? 3);
  const baseDelayMs = options.baseDelayMs ?? 1500;
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 1; ; attempt++) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isTransientPrismaError(error)) {
        throw error;
      }
      const delayMs = baseDelayMs * attempt;
      options.onRetry?.(error, attempt, delayMs);
      await sleep(delayMs);
    }
  }
}
