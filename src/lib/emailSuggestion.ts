// "name@gmial.com" → "name@gmail.com". Only a suggestion: the typed address may be right.

/** The mailbox providers people type, and close real ones that must not be "corrected". */
const PROVIDERS = [
  'gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.de', 'hotmail.com.tr', 'outlook.com', 'outlook.de', 'outlook.com.tr',
  'yahoo.com', 'yahoo.de', 'yahoo.com.tr', 'ymail.com', 'icloud.com', 'live.com', 'live.de', 't-online.de', 'freenet.de',
  'proton.me', 'protonmail.com', 'yandex.com', 'yandex.com.tr', 'mynet.com', 'gmx.de', 'gmx.net', 'gmx.at', 'gmx.ch', 'web.de',
];
const REAL_NEIGHBOURS = new Set(['mail.com', 'email.com', 'fmail.com', 'hotmail.it', 'hotmail.es', 'hotmail.fr', 'hotmail.be', 'hotmail.nl', 'hotmail.se', 'outlook.at', 'outlook.es', 'outlook.fr', 'outlook.it', 'outlook.be', 'outlook.dk', 'outlook.ie', 'yandex.ru']);
/** Not one slip away, but no mailbox exists there. */
const KNOWN_SLIPS: Record<string, string> = { 'gmail.de': 'gmail.com', 'gmail.com.tr': 'gmail.com', 'gmail.tr': 'gmail.com', gmail: 'gmail.com', hotmail: 'hotmail.com', outlook: 'outlook.com' };
/** A short domain is one letter away from too many real companies. */
const MIN_LENGTH = 9;

/** One letter missing, extra, wrong, or two neighbours swapped. */
function oneSlipApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/** The address the person probably meant, or null. */
export function suggestEmail(typed: string): string | null {
  const [, local, rawDomain] = /^([^\s@]+)@([^\s@]+)$/.exec(typed.trim()) ?? [];
  if (!local) return null;
  const domain = rawDomain.toLowerCase();
  if (PROVIDERS.includes(domain) || REAL_NEIGHBOURS.has(domain)) return null;
  const meant = Object.hasOwn(KNOWN_SLIPS, domain) ? KNOWN_SLIPS[domain] : PROVIDERS.find((p) => p.length >= MIN_LENGTH && oneSlipApart(domain, p));
  return meant ? `${local}@${meant}` : null;
}
