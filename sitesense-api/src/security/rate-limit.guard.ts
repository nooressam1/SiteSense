import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const RATE_LIMIT_METADATA_KEY = 'sitesense:rate_limit';

export interface RateLimitOptions {
  key: string;
  max: number;
  windowMs: number;
  message?: string;
}

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_METADATA_KEY, options);

interface Bucket {
  count: number;
  resetAt: number;
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly reflector: Reflector) { }

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!options) return true;

    const http = context.switchToHttp();
    const req = http.getRequest<{
      ip?: string;
      socket?: { remoteAddress?: string };
    }>();
    const res = http.getResponse<{
      setHeader?: (name: string, value: string | number) => void;
    }>();

    const now = Date.now();
    this.pruneExpired(now);

    const clientId = req?.ip || req?.socket?.remoteAddress || 'unknown';
    const bucketKey = `${options.key}:${clientId}`;

    let bucket = this.buckets.get(bucketKey);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      this.buckets.set(bucketKey, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, options.max - bucket.count);
    const resetSeconds = Math.ceil(bucket.resetAt / 1000);

    if (typeof res?.setHeader === 'function') {
      res.setHeader('X-RateLimit-Limit', options.max);
      res.setHeader('X-RateLimit-Remaining', remaining);
      res.setHeader('X-RateLimit-Reset', resetSeconds);
    }

    if (bucket.count > options.max) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((bucket.resetAt - now) / 1000),
      );
      if (typeof res?.setHeader === 'function') {
        res.setHeader('Retry-After', retryAfterSeconds);
      }
      throw new HttpException(
        options.message ?? 'Too many requests, please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }

  private pruneExpired(now: number): void {
    if (this.buckets.size <= 1000) return;
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }
  }
}
