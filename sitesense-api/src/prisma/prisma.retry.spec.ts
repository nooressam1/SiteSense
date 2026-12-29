import { describe, expect, it, vi } from 'vitest';
import { isTransientPrismaError, withPrismaRetry } from './prisma.retry.js';

function createPrismaError(code: string, message = 'Prisma error') {
  return Object.assign(new Error(message), { code });
}

describe('isTransientPrismaError', () => {
  it.each(['P1001', 'P1002', 'P1017', 'P2024'])(
    'treats Prisma code %s as transient',
    (code) => {
      expect(isTransientPrismaError(createPrismaError(code))).toBe(true);
    },
  );

  it('treats PrismaClientInitializationError as transient', () => {
    const err = new Error('Init failed');
    err.name = 'PrismaClientInitializationError';
    expect(isTransientPrismaError(err)).toBe(true);
  });

  it('rejects non-transient Prisma codes and generic errors', () => {
    expect(
      isTransientPrismaError(
        createPrismaError('P2002', 'Unique constraint failed'),
      ),
    ).toBe(false);
    expect(
      isTransientPrismaError(
        createPrismaError('P1013', 'The provided database string is invalid'),
      ),
    ).toBe(false);
    expect(
      isTransientPrismaError(
        createPrismaError('P1013', 'Connection timed out wording'),
      ),
    ).toBe(false);
    expect(isTransientPrismaError(new Error('boom'))).toBe(false);
    expect(isTransientPrismaError(null)).toBe(false);
  });
});

describe('withPrismaRetry', () => {
  it('returns immediately when the first attempt succeeds', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const op = vi.fn().mockResolvedValue('ok');

    await expect(withPrismaRetry(op, { sleep })).resolves.toBe('ok');
    expect(op).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries transient Prisma errors with linear backoff until succeeding', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const onRetry = vi.fn();
    const err1 = createPrismaError('P1001', "Can't reach database server");
    const err2 = new Error('Server has closed the connection');
    err2.name = 'PrismaClientInitializationError';

    const op = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(err1)
      .mockRejectedValueOnce(err2)
      .mockResolvedValueOnce('recovered');

    await expect(
      withPrismaRetry(op, { attempts: 3, baseDelayMs: 500, sleep, onRetry }),
    ).resolves.toBe('recovered');

    expect(op).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenNthCalledWith(1, err1, 1, 500);
    expect(onRetry).toHaveBeenNthCalledWith(2, err2, 2, 1000);
    expect(sleep).toHaveBeenNthCalledWith(1, 500);
    expect(sleep).toHaveBeenNthCalledWith(2, 1000);
  });

  it('does not retry non-transient errors', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const err = createPrismaError('P2002', 'Unique constraint failed');
    const op = vi.fn().mockRejectedValue(err);

    await expect(withPrismaRetry(op, { sleep })).rejects.toBe(err);
    expect(op).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('throws the last error after exhausting attempts', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const err1 = createPrismaError('P1001', 'first');
    const err2 = createPrismaError('P1017', 'second');
    const op = vi
      .fn()
      .mockRejectedValueOnce(err1)
      .mockRejectedValueOnce(err2);

    await expect(
      withPrismaRetry(op, { attempts: 2, baseDelayMs: 100, sleep }),
    ).rejects.toBe(err2);
    expect(op).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep).toHaveBeenCalledWith(100);
  });
});
