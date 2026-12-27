import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateOrReservedIp, stripIpFormatting } from './ip-ranges.js';

export const MAX_URL_LENGTH = 2048;

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

export type DnsLookupFn = (
  hostname: string,
) => Promise<Array<{ address: string }>>;

const defaultDnsLookup: DnsLookupFn = (hostname) =>
  dnsLookup(hostname, { all: true, verbatim: true });

/** Returns true if a URL hostname is clearly local/internal or a private IP literal. */
export function isBlockedHostname(hostname: string): boolean {
  const host = stripIpFormatting(hostname).toLowerCase().replace(/\.$/, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  if (isIP(host) !== 0) {
    return isPrivateOrReservedIp(host);
  }

  return false;
}

/** Synchronous validation for user-supplied HTTP/HTTPS URLs. */
export function validatePublicHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new UnsafeUrlError('startUrl is required');
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    throw new UnsafeUrlError('startUrl is required');
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    throw new UnsafeUrlError(
      `startUrl is too long (maximum ${MAX_URL_LENGTH} characters)`,
    );
  }

  if (hasControlChar(trimmed)) {
    throw new UnsafeUrlError('startUrl contains invalid characters');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UnsafeUrlError('startUrl must be a valid URL');
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new UnsafeUrlError('startUrl must use http:// or https://');
  }

  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError('URLs with embedded credentials are not allowed');
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new UnsafeUrlError(
      'Local and private network URLs cannot be audited',
    );
  }

  const host = stripIpFormatting(parsed.hostname);
  if (
    isIP(host) === 0 &&
    (!host.includes('.') ||
      host.startsWith('.') ||
      host.endsWith('.') ||
      host.includes('..'))
  ) {
    throw new UnsafeUrlError('startUrl must include a valid public domain');
  }

  return parsed.href;
}

/**
 * Validates a URL syntactically AND resolves its DNS records to verify that
 * every target IP is a public unicast address (blocks DNS rebinding / SSRF).
 */
export async function assertSafeCrawlUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<URL> {
  const validated = validatePublicHttpUrl(rawUrl);
  const parsed = new URL(validated);
  const host = stripIpFormatting(parsed.hostname);

  if (isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new UnsafeUrlError(
        'Local and private network URLs cannot be audited',
      );
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await lookupFn(host);
  } catch {
    throw new UnsafeUrlError(`Could not resolve host: ${host}`);
  }

  if (!records || records.length === 0) {
    throw new UnsafeUrlError(`Could not resolve host: ${host}`);
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new UnsafeUrlError(
        'Local and private network URLs cannot be audited',
      );
    }
  }

  return parsed;
}

/** Allows only explicit http:// or https:// URLs without control characters or embedded credentials. */
export function toSafeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;

  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH || hasControlChar(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  return parsed.href;
}

/** Extracts a sanitized filename slug from a URL hostname. */
export function getSafeFilenameSlug(
  rawUrl: string,
  fallback = 'report',
): string {
  let hostname: string;
  try {
    hostname = new URL(rawUrl).hostname;
  } catch {
    return fallback;
  }

  const slug = hostname
    .replace(/[^a-z0-9.-]/gi, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 100);

  return slug || fallback;
}
