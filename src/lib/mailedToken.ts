import { createHash, randomBytes } from 'crypto';

/**
 * The token in a mailed link (password reset, e-mail verification). The mail
 * carries the raw value; the row keeps `sha256:<hex>`, so reading the table —
 * or a backup of it — yields no usable link.
 */
const PREFIX = 'sha256:';

export function newMailedToken(): { raw: string; stored: string } {
  const raw = randomBytes(32).toString('hex');
  return { raw, stored: storedMailedToken(raw) };
}

export function storedMailedToken(raw: string): string {
  return PREFIX + createHash('sha256').update(raw).digest('hex');
}

/**
 * The row a followed link belongs to. Rows written before tokens were digested
 * hold the raw value, so it is tried second — never for something that looks
 * like a stored digest, which would make the column itself a working token.
 * The second lookup can go once those links have expired (7 days after rollout).
 */
export async function findByMailedToken<T>(raw: string, find: (stored: string) => Promise<T | null>): Promise<T | null> {
  return (await find(storedMailedToken(raw))) ?? (raw.startsWith(PREFIX) ? null : await find(raw));
}
