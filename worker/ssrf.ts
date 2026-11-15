/**
 * SSRF guard for the URL-fetch proxy. Pure functions so they can be unit
 * tested outside the Workers runtime.
 */

export interface UrlCheck {
  ok: boolean;
  reason?: string;
  url?: URL;
}

const BLOCKED_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', 'metadata.google.internal', 'metadata', 'instance-data']);
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.intranet', '.onion', '.arpa'];

/** Parse an IPv4 dotted-quad; returns the 32-bit number or null. */
export function parseIPv4(host: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

function inRange(ip: number, cidr: string): boolean {
  const [base, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const baseNum = parseIPv4(base!)!;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ip & mask) >>> 0 === (baseNum & mask) >>> 0;
}

const PRIVATE_V4 = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10', // CGNAT
  '127.0.0.0/8',
  '169.254.0.0/16', // link-local + cloud metadata
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4', // multicast
  '240.0.0.0/4', // reserved + broadcast
];

export function isPrivateIPv4(host: string): boolean {
  const ip = parseIPv4(host);
  if (ip == null) return false;
  return PRIVATE_V4.some((cidr) => inRange(ip, cidr));
}

/** Expand an IPv6 textual address to 8 hextets (numbers). Returns null if invalid. */
export function parseIPv6(host: string): number[] | null {
  let h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h.includes('%')) h = h.slice(0, h.indexOf('%')); // zone id
  // Embedded IPv4 tail, e.g. ::ffff:127.0.0.1
  const v4tail = /:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (v4tail) {
    const v4 = parseIPv4(v4tail[1]!);
    if (v4 == null) return null;
    h = h.slice(0, v4tail.index) + `:${(v4 >>> 16).toString(16)}:${(v4 & 0xffff).toString(16)}`;
  }
  const halves = h.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && head.length !== 8) return null;
  const fill = 8 - head.length - tail.length;
  if (fill < 0) return null;
  const parts = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...tail];
  if (parts.length !== 8) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
    out.push(parseInt(p, 16));
  }
  return out;
}

export function isPrivateIPv6(host: string): boolean {
  const p = parseIPv6(host);
  if (!p) return false;
  const [a, b] = p as [number, number, ...number[]];
  if (p.every((x) => x === 0)) return true; // ::
  if (p.slice(0, 7).every((x) => x === 0) && p[7] === 1) return true; // ::1
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d
  if (p.slice(0, 5).every((x) => x === 0) && (p[5] === 0xffff || p[5] === 0)) {
    const v4 = `${p[6]! >> 8}.${p[6]! & 0xff}.${p[7]! >> 8}.${p[7]! & 0xff}`;
    return isPrivateIPv4(v4);
  }
  if ((a & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((a & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((a & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (a === 0x2001 && b === 0x0db8) return true; // documentation
  if (a === 0x0064 && b === 0xff9b) return true; // 64:ff9b::/96 NAT64 (could map to private v4)
  return false;
}

export function isBlockedHostname(hostname: string, extraBlocklist: string[] = []): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (BLOCKED_HOSTNAMES.has(h)) return true;
  if (BLOCKED_SUFFIXES.some((s) => h.endsWith(s))) return true;
  if (!h.includes('.') && !h.startsWith('[')) return true; // bare single-label names
  if (extraBlocklist.some((b) => b && (h === b || h.endsWith(`.${b}`)))) return true;
  return false;
}

/**
 * Validate a user-supplied URL before the proxy fetches it.
 * Rejects non-http(s), credentials, private/loopback/link-local IPs and
 * internal-looking hostnames. DNS resolution is checked separately.
 */
export function validateTargetUrl(input: string, extraBlocklist: string[] = []): UrlCheck {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'Only http(s) URLs are allowed' };
  if (url.username || url.password) return { ok: false, reason: 'Credentials in URLs are not allowed' };
  const host = url.hostname;
  if (!host) return { ok: false, reason: 'Missing host' };
  if (host.startsWith('[') || host.includes(':')) {
    if (isPrivateIPv6(host) || !parseIPv6(host)) return { ok: false, reason: 'Private or invalid IPv6 address' };
    return { ok: true, url };
  }
  if (/^\d+$/.test(host) || /^0x/i.test(host) || /^\d+\.\d+$/.test(host) || /^\d+\.\d+\.\d+$/.test(host)) {
    return { ok: false, reason: 'Numeric host forms are not allowed' };
  }
  if (parseIPv4(host) != null) {
    if (isPrivateIPv4(host)) return { ok: false, reason: 'Private IP addresses are not allowed' };
    return { ok: true, url };
  }
  if (isBlockedHostname(host, extraBlocklist)) return { ok: false, reason: 'Hostname is not allowed' };
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (![80, 443, 8080, 8443].includes(port)) return { ok: false, reason: 'Port is not allowed' };
  return { ok: true, url };
}

/** Does any resolved address belong to a private range? */
export function anyPrivateAddress(addresses: string[]): boolean {
  return addresses.some((a) => (a.includes(':') ? isPrivateIPv6(a) : isPrivateIPv4(a)));
}
