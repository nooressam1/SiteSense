import { describe, expect, it, vi } from 'vitest';
import {
  DailyAuditQuotaService,
  type DailyQuotaStore,
  getNextMidnightUtcMs,
  getUtcDayKey,
} from './daily-audit-quota.service.js';

function createMockStore() {
  const counts = new Map<string, number>();
  const expireSpy = vi.fn(async () => 1);
  const store: DailyQuotaStore = {
    incr: vi.fn(async (key: string) => {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    }),
    expire: expireSpy,
  };
  return { store, counts, expireSpy };
}

describe('DailyAuditQuotaService', () => {
  it('computes UTC day keys and next midnight UTC timestamps', () => {
    const lateNight = new Date('2026-12-23T23:59:00.000Z');
    expect(getUtcDayKey(lateNight)).toBe('2026-12-23');
    expect(getNextMidnightUtcMs(lateNight)).toBe(
      Date.parse('2026-12-24T00:00:00.000Z'),
    );
  });

  it('allows 3 audits per UTC day, sets TTL on first hit, and resets at midnight UTC', async () => {
    const { store, expireSpy } = createMockStore();
    const service = new DailyAuditQuotaService(store);
    const day1 = new Date('2026-12-23T23:59:00.000Z');

    const r1 = await service.consume('203.0.113.10', day1);
    expect(r1).toMatchObject({
      allowed: true,
      limit: 3,
      remaining: 2,
      retryAfterSeconds: 60,
    });
    expect(expireSpy).toHaveBeenCalledTimes(1);
    expect(expireSpy).toHaveBeenCalledWith(
      'sitesense:quota:audit:2026-12-23:203.0.113.10',
      60,
    );

    const r2 = await service.consume('203.0.113.10', day1);
    expect(r2).toMatchObject({ allowed: true, remaining: 1 });

    const r3 = await service.consume('203.0.113.10', day1);
    expect(r3).toMatchObject({ allowed: true, remaining: 0 });

    const r4 = await service.consume('203.0.113.10', day1);
    expect(r4).toMatchObject({ allowed: false, remaining: 0 });

    // Separate IP gets its own quota
    const otherIp = await service.consume('203.0.113.20', day1);
    expect(otherIp).toMatchObject({ allowed: true, remaining: 2 });

    // Next UTC day at midnight resets the quota
    const day2 = new Date('2026-12-24T00:00:00.000Z');
    const reset = await service.consume('203.0.113.10', day2);
    expect(reset).toMatchObject({ allowed: true, remaining: 2 });
  });

  it('falls back to in-memory enforcement if Redis errors', async () => {
    const failingStore: DailyQuotaStore = {
      incr: vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
      expire: vi.fn(async () => 0),
    };
    const service = new DailyAuditQuotaService(failingStore);
    const now = new Date('2026-12-23T12:00:00.000Z');

    expect((await service.consume('203.0.113.30', now)).allowed).toBe(true);
    expect((await service.consume('203.0.113.30', now)).allowed).toBe(true);
    expect((await service.consume('203.0.113.30', now)).allowed).toBe(true);
    expect((await service.consume('203.0.113.30', now)).allowed).toBe(false);
  });
});
