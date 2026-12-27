import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { Redis } from 'ioredis';

export const DAILY_AUDIT_QUOTA_STORE = Symbol('DAILY_AUDIT_QUOTA_STORE');
const DEFAULT_DAILY_LIMIT = 3;
const KEY_PREFIX = 'sitesense:quota:audit';

export interface DailyQuotaStore {
  get?(key: string): Promise<string | null>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  quit?: () => Promise<unknown>;
  disconnect?: () => void;
}

export interface DailyQuotaResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

export function getUtcDayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function getNextMidnightUtcMs(now = new Date()): number {
  return Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
    0,
  );
}

function readDailyLimit(): number {
  const raw = Number(process.env.SCAN_RATE_LIMIT_MAX);
  return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_DAILY_LIMIT;
}

@Injectable()
export class DailyAuditQuotaService implements OnModuleDestroy {
  private readonly logger = new Logger(DailyAuditQuotaService.name);
  private readonly store: DailyQuotaStore;
  private readonly ownedRedis: Redis | null;
  private readonly fallbackBuckets = new Map<string, number>();
  private lastFallbackErrorDay = '';

  constructor(
    @Optional()
    @Inject(DAILY_AUDIT_QUOTA_STORE)
    injectedStore?: DailyQuotaStore,
  ) {
    if (injectedStore) {
      this.store = injectedStore;
      this.ownedRedis = null;
      return;
    }

    const redisUrl = process.env.REDIS_URL?.trim();
    const redisOptions = {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    };

    const client = redisUrl
      ? new Redis(redisUrl, redisOptions)
      : new Redis({
          host: process.env.REDIS_HOST?.trim() || '127.0.0.1',
          port: Number(process.env.REDIS_PORT) || 6379,
          ...redisOptions,
        });

    client.on('error', (err) => {
      // Handled per-request via fallback store; avoid unhandled EventEmitter crashes.
      this.logger.debug(`Redis quota client error: ${err.message}`);
    });

    this.ownedRedis = client;
    this.store = client;
  }

  async consume(
    clientId: string,
    now = new Date(),
  ): Promise<DailyQuotaResult> {
    const limit = readDailyLimit();
    const dayKey = getUtcDayKey(now);
    const resetAtMs = getNextMidnightUtcMs(now);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((resetAtMs - now.getTime()) / 1000),
    );
    const bucketKey = `${dayKey}:${clientId}`;
    const redisKey = `${KEY_PREFIX}:${bucketKey}`;

    let count: number;
    try {
      if (this.ownedRedis && this.ownedRedis.status === 'wait') {
        await this.ownedRedis.connect();
      }
      count = await this.store.incr(redisKey);
      if (count === 1) {
        await this.store.expire(redisKey, retryAfterSeconds);
      }
    } catch (err) {
      if (this.lastFallbackErrorDay !== dayKey) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Redis unavailable for daily audit quota (${message}); using in-memory fallback`,
        );
        this.lastFallbackErrorDay = dayKey;
      }
      count = this.consumeFallback(dayKey, bucketKey);
    }

    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetAtMs,
      retryAfterSeconds,
    };
  }

  async getQuota(
    clientId: string,
    now = new Date(),
  ): Promise<DailyQuotaResult> {
    const limit = readDailyLimit();
    const dayKey = getUtcDayKey(now);
    const resetAtMs = getNextMidnightUtcMs(now);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((resetAtMs - now.getTime()) / 1000),
    );
    const bucketKey = `${dayKey}:${clientId}`;
    const redisKey = `${KEY_PREFIX}:${bucketKey}`;

    let count = 0;
    try {
      if (this.ownedRedis && this.ownedRedis.status === 'wait') {
        await this.ownedRedis.connect();
      }
      const raw = await this.store.get?.(redisKey);
      const parsed = raw ? Number(raw) : 0;
      count = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      count = this.fallbackBuckets.get(bucketKey) ?? 0;
    }

    return {
      allowed: count < limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetAtMs,
      retryAfterSeconds,
    };
  }

  private consumeFallback(dayKey: string, bucketKey: string): number {
    for (const key of this.fallbackBuckets.keys()) {
      if (!key.startsWith(`${dayKey}:`)) {
        this.fallbackBuckets.delete(key);
      }
    }
    const next = (this.fallbackBuckets.get(bucketKey) ?? 0) + 1;
    this.fallbackBuckets.set(bucketKey, next);
    return next;
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.ownedRedis) return;
    if (this.ownedRedis.status === 'ready') {
      await this.ownedRedis.quit().catch(() => {
        this.ownedRedis?.disconnect();
      });
    } else if (this.ownedRedis.status !== 'end') {
      this.ownedRedis.disconnect();
    }
  }
}
