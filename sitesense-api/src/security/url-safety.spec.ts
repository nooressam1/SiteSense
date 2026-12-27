import { describe, expect, it } from 'vitest';
import { validateEmailAddress } from './email-validation.js';
import { isPrivateOrReservedIp } from './ip-ranges.js';
import {
  assertSafeCrawlUrl,
  getSafeFilenameSlug,
  toSafeHref,
  UnsafeUrlError,
} from './url-safety.js';

describe('isPrivateOrReservedIp', () => {
  it('blocks private, loopback, link-local, metadata, and reserved IPs', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '224.0.0.1',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456:789a::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      'not-an-ip',
    ];
    for (const ip of blocked) {
      expect(isPrivateOrReservedIp(ip), `expected ${ip} to be blocked`).toBe(
        true,
      );
    }
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrReservedIp('172.32.0.1')).toBe(false);
    expect(isPrivateOrReservedIp('100.63.0.1')).toBe(false);
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false);
    expect(isPrivateOrReservedIp('::ffff:93.184.216.34')).toBe(false);
  });
});

describe('assertSafeCrawlUrl', () => {
  it('rejects hostnames that resolve to private or loopback IPs', async () => {
    await expect(
      assertSafeCrawlUrl('https://evil.example', async () => [
        { address: '127.0.0.1' },
      ]),
    ).rejects.toThrow(UnsafeUrlError);

    await expect(
      assertSafeCrawlUrl('https://meta.example', async () => [
        { address: '93.184.216.34' },
        { address: '169.254.169.254' },
      ]),
    ).rejects.toThrow(UnsafeUrlError);

    await expect(
      assertSafeCrawlUrl('https://v6.example', async () => [{ address: '::1' }]),
    ).rejects.toThrow(UnsafeUrlError);

    await expect(
      assertSafeCrawlUrl('https://empty.example', async () => []),
    ).rejects.toThrow(UnsafeUrlError);
  });

  it('accepts hostnames that resolve exclusively to public IPs', async () => {
    const parsed = await assertSafeCrawlUrl('https://example.com/page', async () => [
      { address: '93.184.216.34' },
    ]);
    expect(parsed.href).toBe('https://example.com/page');
  });
});

describe('validateEmailAddress', () => {
  it('accepts and normalizes valid email addresses', () => {
    expect(validateEmailAddress('  User.Name+tag@Example.COM  ')).toBe(
      'User.Name+tag@example.com',
    );
  });

  it('rejects header injection, malformed addresses, and oversized values', () => {
    expect(() => validateEmailAddress('')).toThrow();
    expect(() => validateEmailAddress('a@b.com\r\nBcc:evil@x.com')).toThrow();
    expect(() => validateEmailAddress('a@localhost')).toThrow();
    expect(() => validateEmailAddress('a@example.c')).toThrow();
    expect(() => validateEmailAddress('a..b@example.com')).toThrow();
    expect(() =>
      validateEmailAddress(`${'a'.repeat(245)}@example.com`),
    ).toThrow();
  });
});

describe('toSafeHref & getSafeFilenameSlug', () => {
  it('allows only explicit http/https URLs without credentials', () => {
    expect(toSafeHref('https://example.com/help')).toBe(
      'https://example.com/help',
    );
    expect(toSafeHref('javascript:alert(1)')).toBeNull();
    expect(toSafeHref('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(toSafeHref('https://user:pass@example.com')).toBeNull();
    expect(toSafeHref('/relative')).toBeNull();
    expect(toSafeHref(null)).toBeNull();
  });

  it('sanitizes hostname slugs and falls back safely', () => {
    expect(getSafeFilenameSlug('https://example.com/path')).toBe('example.com');
    expect(getSafeFilenameSlug('not-a-url')).toBe('report');
    expect(getSafeFilenameSlug('https://..foo..bar../x')).toBe('foo.bar');
  });
});
