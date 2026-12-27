import { HttpException, HttpStatus, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { RateLimitGuard, type RateLimitOptions } from './rate-limit.guard.js';

function createContext(ip: string) {
  const headers = new Map<string, string | number>();
  const ctx = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ ip, socket: { remoteAddress: ip } }),
      getResponse: () => ({
        setHeader: (name: string, value: string | number) => {
          headers.set(name, value);
        },
      }),
    }),
  } as unknown as ExecutionContext;
  return { ctx, headers };
}

describe('RateLimitGuard', () => {
  it('allows requests within limit, sets headers, and returns 429 when exceeded', () => {
    const options: RateLimitOptions = {
      key: 'test:endpoint',
      max: 2,
      windowMs: 60_000,
      message: 'Limit hit',
    };
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(options),
    } as unknown as Reflector;
    const guard = new RateLimitGuard(reflector);

    const first = createContext('203.0.113.10');
    expect(guard.canActivate(first.ctx)).toBe(true);
    expect(first.headers.get('X-RateLimit-Limit')).toBe(2);
    expect(first.headers.get('X-RateLimit-Remaining')).toBe(1);

    const second = createContext('203.0.113.10');
    expect(guard.canActivate(second.ctx)).toBe(true);
    expect(second.headers.get('X-RateLimit-Remaining')).toBe(0);

    const third = createContext('203.0.113.10');
    let thrown: unknown;
    try {
      guard.canActivate(third.ctx);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(third.headers.get('Retry-After')).toBeDefined();

    // Separate IP gets its own bucket
    const otherIp = createContext('203.0.113.20');
    expect(guard.canActivate(otherIp.ctx)).toBe(true);
    expect(otherIp.headers.get('X-RateLimit-Remaining')).toBe(1);
  });
});
