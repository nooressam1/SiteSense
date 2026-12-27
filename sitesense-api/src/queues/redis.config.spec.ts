import { describe, expect, it } from 'vitest';
import { buildBullRedisConnection } from './redis.config.js';

describe('buildBullRedisConnection', () => {
  it('defaults to localhost:6379 when no env vars are set', () => {
    expect(buildBullRedisConnection({})).toEqual({
      host: '127.0.0.1',
      port: 6379,
      maxRetriesPerRequest: null,
    });
  });

  it('uses REDIS_HOST and REDIS_PORT when REDIS_URL is not set', () => {
    expect(
      buildBullRedisConnection({
        REDIS_HOST: 'redis.internal',
        REDIS_PORT: '6380',
      }),
    ).toEqual({
      host: 'redis.internal',
      port: 6380,
      maxRetriesPerRequest: null,
    });
  });

  it('parses plain redis:// REDIS_URL without TLS', () => {
    const conn = buildBullRedisConnection({
      REDIS_URL: 'redis://red-abc123:6379',
    });
    expect(conn).toEqual({
      host: 'red-abc123',
      port: 6379,
      maxRetriesPerRequest: null,
    });
    expect(conn.tls).toBeUndefined();
  });

  it('parses rediss:// REDIS_URL with credentials, db, and TLS', () => {
    expect(
      buildBullRedisConnection({
        REDIS_URL: 'rediss://default:p%40ss@oregon-keyvalue.render.com:6379/2',
      }),
    ).toEqual({
      host: 'oregon-keyvalue.render.com',
      port: 6379,
      username: 'default',
      password: 'p@ss',
      db: 2,
      tls: {},
      maxRetriesPerRequest: null,
    });
  });

  it('throws on unsupported REDIS_URL protocol', () => {
    expect(() =>
      buildBullRedisConnection({ REDIS_URL: 'http://localhost:6379' }),
    ).toThrow(/Unsupported REDIS_URL protocol/);
  });
});
