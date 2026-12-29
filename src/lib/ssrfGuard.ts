import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Guard for URLs the server will fetch on someone else's say-so (#893).
 *
 * A webhook URL is admin-supplied and then called *from the server's network
 * position*, which is a very different place from the admin's browser:
 * `http://127.0.0.1:3306` reaches the database, and
 * `http://169.254.169.254/latest/meta-data/` reaches the cloud metadata service
 * and, with it, instance credentials. `z.url()` accepted both.
 */

/** Hostnames that are never legitimate outbound targets, whatever they resolve to. */
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];
const BLOCKED_NAMES = ['localhost'];

function isPrivateV4(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true; // link-local, incl. cloud metadata
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol, TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast + reserved
  return false;
}

/** The eight 16-bit groups of a valid IPv6 address, whatever way it is spelled. */
function v6Groups(ip: string): number[] {
  const parse = (part: string) =>
    part === ''
      ? []
      : part.split(':').flatMap((g) => {
          if (!g.includes('.')) return [parseInt(g, 16)];
          const [a, b, c, d] = g.split('.').map(Number);
          return [(a << 8) | b, (c << 8) | d];
        });
  const [head, tail] = ip.split('%')[0].split('::');
  const left = parse(head);
  if (tail === undefined) return left;
  const right = parse(tail);
  return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right];
}

const embeddedV4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

function isPrivateV6(ip: string): boolean {
  const g = v6Groups(ip);
  // IPv4 carried in IPv6 is judged by the address it carries: mapped
  // (::ffff:0:0/96), NAT64 (64:ff9b::/96) and 6to4 (2002::/16).
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return isPrivateV4(embeddedV4(g[6], g[7]));
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return isPrivateV4(embeddedV4(g[6], g[7]));
  if (g[0] === 0x2002) return isPrivateV4(embeddedV4(g[1], g[2]));
  // Only 2000::/3 is global unicast: this refuses ::, ::1, IPv4-compatible,
  // unique-local, link-local, site-local and multicast in one rule.
  if ((g[0] & 0xe000) !== 0x2000) return true;
  if (g[0] === 0x2001 && g[1] < 0x200) return true; // IETF protocol, incl. Teredo
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  return false;
}

export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isPrivateV4(ip);
  if (family === 6) return isPrivateV6(ip);
  return true; // not an address we can reason about — refuse
}

export class SsrfBlockedError extends Error {}

/**
 * The host did not resolve. Still a refusal (nothing is fetched), but unlike a
 * private address it may be transient — a webhook retry (#1695) is worth it.
 */
export class SsrfUnresolvedError extends SsrfBlockedError {}

/**
 * Throws `SsrfBlockedError` unless `raw` is an https URL on a public address.
 *
 * The check is on the **resolved** addresses, not the hostname string: a name
 * an attacker controls can point at 127.0.0.1 just as easily as a literal can.
 * (This narrows DNS rebinding rather than eliminating it — the name is resolved
 * again by `fetch`, and a short TTL can return something different the second
 * time. Closing that fully means pinning the connection to the checked IP,
 * which `fetch` gives no hook for; it is a much smaller window than accepting
 * `http://169.254.169.254` outright.)
 */
export async function assertPublicHttpsUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SsrfBlockedError('Not a valid URL');
  }

  // https only: plaintext would send the payload — real business data, see
  // WEBHOOK_EVENTS — over the wire in the clear.
  if (url.protocol !== 'https:') {
    throw new SsrfBlockedError('Only https:// webhook URLs are allowed');
  }
  if (url.username || url.password) {
    throw new SsrfBlockedError('Credentials in the URL are not allowed');
  }

  // `hostname` keeps the brackets of an IPv6 literal; `isIP` wants it without.
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (BLOCKED_NAMES.includes(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new SsrfBlockedError('That host is not a permitted target');
  }

  // A literal address needs no DNS round-trip.
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new SsrfBlockedError('That address is not a permitted target');
    return url;
  }

  let addresses;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new SsrfUnresolvedError('That host could not be resolved');
  }
  if (addresses.length === 0) throw new SsrfUnresolvedError('That host could not be resolved');
  // Every answer must be public: one private record among them is enough for a
  // resolver to hand `fetch` the internal one.
  for (const a of addresses) {
    if (isPrivateAddress(a.address)) {
      throw new SsrfBlockedError('That host resolves to a private address');
    }
  }
  return url;
}
