import type { RedisOptions } from 'bullmq';

export function buildBullRedisConnection(
  env: NodeJS.ProcessEnv = process.env,
): RedisOptions {
  const redisUrl = env.REDIS_URL?.trim();
  if (redisUrl) {
    const parsed = new URL(redisUrl);
    if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
      throw new Error(`Unsupported REDIS_URL protocol: ${parsed.protocol}`);
    }

    const options: RedisOptions = {
      host: parsed.hostname,
      port: parsed.port ? Number(parsed.port) : 6379,
      maxRetriesPerRequest: null,
    };

    if (parsed.username) {
      options.username = decodeURIComponent(parsed.username);
    }
    if (parsed.password) {
      options.password = decodeURIComponent(parsed.password);
    }

    const dbRaw = parsed.pathname.replace(/^\//, '');
    if (dbRaw && /^\d+$/.test(dbRaw)) {
      options.db = Number(dbRaw);
    }

    if (parsed.protocol === 'rediss:') {
      options.tls = {};
    }

    return options;
  }

  return {
    host: env.REDIS_HOST?.trim() || '127.0.0.1',
    port: Number(env.REDIS_PORT) || 6379,
    maxRetriesPerRequest: null,
  };
}
