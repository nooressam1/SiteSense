import { isIP } from 'node:net';

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  if (octets.some((n) => n < 0 || n > 255)) return null;
  return [octets[0], octets[1], octets[2], octets[3]];
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true; // fail closed on unparseable IPv4
  const [a, b, c] = octets;

  return (
    a === 0 || // 0.0.0.0/8 (unspecified / "this network")
    a === 10 || // 10.0.0.0/8 (RFC 1918)
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 (CGNAT)
    a === 127 || // 127.0.0.0/8 (loopback)
    (a === 169 && b === 254) || // 169.254.0.0/16 (link-local / cloud metadata)
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 (RFC 1918)
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 (IETF protocol assignments)
    (a === 192 && b === 0 && c === 2) || // 192.0.2.0/24 (TEST-NET-1)
    (a === 192 && b === 168) || // 192.168.0.0/16 (RFC 1918)
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 (benchmarking)
    (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24 (TEST-NET-2)
    (a === 203 && b === 0 && c === 113) || // 203.0.113.0/24 (TEST-NET-3)
    a >= 224 // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  );
}

function expandIpv6(raw: string): number[] | null {
  let addr = raw.toLowerCase();

  // Convert trailing dotted IPv4 (e.g. ::ffff:127.0.0.1) to two hex groups.
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const octets = parseIpv4Octets(addr.slice(lastColon + 1));
    if (!octets) return null;
    const g1 = ((octets[0] << 8) | octets[1]).toString(16);
    const g2 = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon)}:${g1}:${g2}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const parts = side.split(':');
    const nums: number[] = [];
    for (const part of parts) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
      nums.push(parseInt(part, 16));
    }
    return nums;
  };

  const left = parseSide(halves[0]);
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseSide(halves[1]);
  if (!right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;

  return [...left, ...Array.from({ length: missing }, () => 0), ...right];
}

function ipv6TailToIpv4(groups: number[]): string {
  return [
    (groups[6] >> 8) & 0xff,
    groups[6] & 0xff,
    (groups[7] >> 8) & 0xff,
    groups[7] & 0xff,
  ].join('.');
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const groups = expandIpv6(ip);
  if (!groups) return true; // fail closed on unparseable IPv6

  const isAllZeroPrefix = (count: number) =>
    groups.slice(0, count).every((g) => g === 0);

  // ::/128 (unspecified) and ::1/128 (loopback)
  if (isAllZeroPrefix(7) && (groups[7] === 0 || groups[7] === 1)) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  if (isAllZeroPrefix(5) && groups[5] === 0xffff) {
    return isPrivateOrReservedIpv4(ipv6TailToIpv4(groups));
  }

  // ::/96 (deprecated IPv4-compatible IPv6)
  if (isAllZeroPrefix(6)) {
    return true;
  }

  // 64:ff9b::/96 (NAT64 well-known) and 64:ff9b:1::/48 (NAT64 local-use)
  if (
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    ((groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0) ||
      groups[2] === 0x0001)
  ) {
    return true;
  }

  // 100::/64 (discard-only)
  if (
    groups[0] === 0x0100 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0
  ) {
    return true;
  }

  // 2001:db8::/32 (documentation)
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) {
    return true;
  }

  // fc00::/7 (unique local)
  if ((groups[0] & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 (link-local) and fec0::/10 (deprecated site-local)
  if ((groups[0] & 0xffc0) === 0xfe80 || (groups[0] & 0xffc0) === 0xfec0) {
    return true;
  }

  // ff00::/8 (multicast)
  if ((groups[0] & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

/** Strips IPv6 brackets and zone identifiers (e.g. `[fe80::1%eth0]` -> `fe80::1`). */
export function stripIpFormatting(ip: string): string {
  const withoutBrackets = ip.trim().replace(/^\[|\]$/g, '');
  const zoneIdx = withoutBrackets.indexOf('%');
  return zoneIdx === -1 ? withoutBrackets : withoutBrackets.slice(0, zoneIdx);
}

/** Returns true if an IPv4 or IPv6 literal belongs to a private, loopback, link-local, or reserved range. */
export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = stripIpFormatting(ip);
  const version = isIP(cleaned);
  if (version === 4) return isPrivateOrReservedIpv4(cleaned);
  if (version === 6) return isPrivateOrReservedIpv6(cleaned);
  return true;
}
