import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { validateStartUrl } from './scans.controller.js';

describe('validateStartUrl', () => {
  it('accepts and normalizes valid public http/https URLs', () => {
    expect(validateStartUrl('  https://example.com  ')).toBe(
      'https://example.com/',
    );
    expect(validateStartUrl('http://example.org/about')).toBe(
      'http://example.org/about',
    );
  });

  it('rejects missing, empty, malformed, or non-HTTP URLs', () => {
    expect(() => validateStartUrl(undefined)).toThrow(BadRequestException);
    expect(() => validateStartUrl('   ')).toThrow(BadRequestException);
    expect(() => validateStartUrl('not-a-url')).toThrow(BadRequestException);
    expect(() => validateStartUrl('javascript:alert(1)')).toThrow(
      BadRequestException,
    );
    expect(() => validateStartUrl('file:///etc/passwd')).toThrow(
      BadRequestException,
    );
    expect(() => validateStartUrl('ftp://example.com')).toThrow(
      BadRequestException,
    );
  });

  it('rejects local, private, credentialed, control-char, and oversized URLs', () => {
    expect(() => validateStartUrl('http://localhost:4000/about')).toThrow(
      BadRequestException,
    );
    expect(() => validateStartUrl('http://127.0.0.1')).toThrow(
      BadRequestException,
    );
    expect(() =>
      validateStartUrl('http://169.254.169.254/latest/meta-data/'),
    ).toThrow(BadRequestException);
    expect(() => validateStartUrl('http://[::1]:3000')).toThrow(
      BadRequestException,
    );
    expect(() => validateStartUrl('https://user:pass@example.com')).toThrow(
      BadRequestException,
    );
    expect(() =>
      validateStartUrl('https://example.com/\r\nX-Injected: true'),
    ).toThrow(BadRequestException);
    expect(() =>
      validateStartUrl(`https://${'a'.repeat(2045)}.com`),
    ).toThrow(BadRequestException);
  });
});
