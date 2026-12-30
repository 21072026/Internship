// When two companies look like one (#4352). Pure: no Prisma; pinned by
// e2e/company-duplicate-rule.unit.spec.ts. Detection only — a person decides.
import { levenshtein, normalizeNameKey, normalizePhoneKey } from '@/lib/duplicateDetection';
import { emailDomain, isFreeMailDomain } from '@/lib/companySignup';

export interface CompanyRecord {
  id: string;
  name: string;
  country: string | null;
  vatId: string | null;
  externalId: string | null;
  websiteUrl: string | null;
  signupDomain: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  sampleData: boolean;
}

export type CompanySignal = 'vatId' | 'externalId' | 'email' | 'phone' | 'domain' | 'name' | 'nameFuzzy';

const SCORE: Record<CompanySignal, number> = {
  vatId: 100,
  externalId: 100,
  email: 60,
  phone: 60,
  domain: 50,
  name: 50,
  nameFuzzy: 45,
};

// Legal forms as normalizeNameKey() spells them, longest first, each with the
// one spelling it stands for.
const LEGAL_FORMS: readonly (readonly [string, string])[] = [
  ['gesellschaft mit beschrankter haftung', 'gmbh'],
  ['ug haftungsbeschrankt co kg', 'ugcokg'],
  ['gmbh co kg', 'gmbhcokg'],
  ['gmbh und co kg', 'gmbhcokg'],
  ['ug haftungsbeschrankt', 'ug'],
  ['limited sirketi', 'ltd'],
  ['anonim sirketi', 'as'],
  ['aktiengesellschaft', 'ag'],
  ['ltd sti', 'ltd'],
  ['limited', 'ltd'],
  ['incorporated', 'inc'],
  ['a s', 'as'],
  ['e k', 'ek'],
  ['e v', 'ev'],
  ['s r l', 'srl'],
  ['s a', 'sa'],
  ['b v', 'bv'],
  ...['gmbh', 'mbh', 'ug', 'ag', 'kg', 'ohg', 'gbr', 'ek', 'ev', 'se', 'ltd', 'llc', 'llp', 'inc', 'corp', 'plc', 'as', 'sa', 'sas', 'sarl', 'srl', 'spa', 'bv', 'nv', 'ab', 'oy', 'aps'].map((f) => [f, f] as const),
];
const FILLER = / (sanayi ve ticaret|san ve tic|san tic|ticaret|tic)$/;

/** "Müller & Söhne GmbH" → { core: "muller sohne", form: "gmbh" }. Umlauts written out (ue, oe, ae, ss) fold to the same key. */
export function companyNameKey(name: string): { core: string; form: string } {
  const full = normalizeNameKey(name.replace(/ß/g, 'ss')).replace(/([aou])e/g, '$1');
  // The folding above touches the forms too, so they are compared folded.
  for (const [written, form] of LEGAL_FORMS) {
    const suffix = ` ${written.replace(/([aou])e/g, '$1')}`;
    if (!full.endsWith(suffix)) continue;
    const core = full.slice(0, -suffix.length).replace(FILLER, '').trim();
    if (core) return { core, form };
  }
  return { core: full, form: '' };
}

/** Marketplaces, shop hosts and networks: a page there says nothing about whose company it is. */
const SHARED_HOST = /(^|\.)(amazon|ebay|etsy|kaufland|otto|trendyol|hepsiburada|n11|facebook|instagram|linkedin|xing|youtube|tiktok|pinterest|google|linktr)\.[a-z.]+$/;

export function websiteDomain(url: string | null): string {
  if (!url?.trim()) return '';
  try {
    const host = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`).hostname.toLowerCase().replace(/^www\./, '');
    return host.includes('.') && !SHARED_HOST.test(host) ? host : '';
  } catch {
    return '';
  }
}

interface CompanyKeys {
  vat: string;
  externalId: string;
  email: string;
  phone: string;
  domains: string[];
  core: string;
  form: string;
  country: string;
  sample: boolean;
}

export const vatKey = (vat: string | null) => (vat ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function companyKeysOf(c: CompanyRecord): CompanyKeys {
  const { core, form } = companyNameKey(c.name);
  const mail = c.contactEmail ? emailDomain(c.contactEmail) : null;
  const domains = [websiteDomain(c.websiteUrl), mail && !isFreeMailDomain(mail) ? mail : '', c.signupDomain?.toLowerCase() ?? ''];
  return {
    vat: vatKey(c.vatId),
    externalId: c.externalId?.trim() ?? '',
    email: c.contactEmail?.trim().toLowerCase() ?? '',
    phone: normalizePhoneKey(c.contactPhone),
    domains: [...new Set(domains.filter(Boolean))],
    core,
    form,
    country: c.country?.toUpperCase() ?? '',
    sample: c.sampleData,
  };
}

/** Two known, different identities: never one company, whatever else matches — and never merged. */
export function areDifferentCompanies(a: Pick<CompanyKeys, 'vat' | 'externalId'>, b: Pick<CompanyKeys, 'vat' | 'externalId'>): boolean {
  return (!!a.vat && !!b.vat && a.vat !== b.vat) || (!!a.externalId && !!b.externalId && a.externalId !== b.externalId);
}

const digitsOf = (s: string) => s.replace(/\D/g, '');

export function companySignals(a: CompanyKeys, b: CompanyKeys, sharedDomains: ReadonlySet<string> = new Set()): CompanySignal[] {
  if (a.sample !== b.sample || areDifferentCompanies(a, b)) return [];
  const signals: CompanySignal[] = [];
  if (a.vat && a.vat === b.vat) signals.push('vatId');
  if (a.externalId && a.externalId === b.externalId) signals.push('externalId');
  // One group, two countries: sister companies share a name, a site and a switchboard.
  if (signals.length === 0 && a.country && b.country && a.country !== b.country) return [];
  if (a.email && a.email === b.email) signals.push('email');
  if (a.phone && a.phone === b.phone) signals.push('phone');
  if (a.domains.some((d) => b.domains.includes(d) && !sharedDomains.has(d))) signals.push('domain');
  // "Müller GmbH" and "Müller KG" are two businesses; a missing form contradicts nothing.
  if (!a.form || !b.form || a.form === b.form) {
    if (a.core && a.core === b.core) signals.push('name');
    // "Filiale 12" and "Filiale 13" are one letter apart and two places.
    else if (a.core.length >= 8 && b.core.length >= 8 && digitsOf(a.core) === digitsOf(b.core) && levenshtein(a.core, b.core, 1) <= 1) signals.push('nameFuzzy');
  }
  return signals;
}

// An agency's address on every shop it looks after is not a sign of anything.
const SHARED_DOMAIN_LIMIT = 5;

export interface CompanyPair<T extends CompanyRecord = CompanyRecord> {
  a: T;
  b: T;
  signals: CompanySignal[];
  score: number;
}

/** The companies on file that one about to be added looks like, strongest first. */
export function findCompanyMatches<T extends CompanyRecord>(candidate: CompanyRecord, companies: readonly T[], cap = 5): { company: T; signals: CompanySignal[] }[] {
  const own = companyKeysOf(candidate);
  const others = companies.map((company) => ({ company, keys: companyKeysOf(company) }));
  const shared = new Set(own.domains.filter((d) => others.filter((o) => o.keys.domains.includes(d)).length >= SHARED_DOMAIN_LIMIT));
  const score = (signals: CompanySignal[]) => signals.reduce((sum, s) => sum + SCORE[s], 0);
  return others
    .map(({ company, keys }) => ({ company, signals: companySignals(own, keys, shared) }))
    .filter((m) => m.signals.length > 0)
    .sort((x, y) => score(y.signals) - score(x.signals))
    .slice(0, cap);
}

/**
 * Every suspicious pair, strongest first. Each signal is an equality on a key —
 * the fuzzy name on the name with one letter left out — so only companies that
 * share a bucket are compared.
 */
export function findCompanyPairs<T extends CompanyRecord>(companies: readonly T[], cap = 1_000): CompanyPair<T>[] {
  const keys = companies.map(companyKeysOf);
  const perDomain = new Map<string, number>();
  for (const k of keys) for (const d of k.domains) perDomain.set(d, (perDomain.get(d) ?? 0) + 1);
  const shared = new Set([...perDomain].filter(([, n]) => n > SHARED_DOMAIN_LIMIT).map(([d]) => d));

  const buckets = new Map<string, number[]>();
  keys.forEach((k, i) => {
    const own = new Set<string>();
    if (k.vat) own.add(`vat:${k.vat}`);
    if (k.externalId) own.add(`ext:${k.externalId}`);
    if (k.email) own.add(`mail:${k.email}`);
    if (k.phone) own.add(`phone:${k.phone}`);
    for (const d of k.domains) if (!shared.has(d)) own.add(`domain:${d}`);
    if (k.core) own.add(`name:${k.core}`);
    if (k.core.length >= 8) for (let c = 0; c < k.core.length; c++) own.add(`name:${k.core.slice(0, c)}${k.core.slice(c + 1)}`);
    for (const key of own) {
      const bucket = buckets.get(key);
      if (bucket) bucket.push(i);
      else buckets.set(key, [i]);
    }
  });

  const seen = new Set<number>();
  const found: { i: number; j: number; signals: CompanySignal[]; score: number }[] = [];
  for (const bucket of buckets.values()) {
    for (let x = 0; x < bucket.length; x++) {
      for (let y = x + 1; y < bucket.length; y++) {
        const [i, j] = [bucket[x], bucket[y]];
        const pair = i * companies.length + j;
        if (seen.has(pair)) continue;
        seen.add(pair);
        const signals = companySignals(keys[i], keys[j], shared);
        if (signals.length) found.push({ i, j, signals, score: signals.reduce((sum, s) => sum + SCORE[s], 0) });
      }
    }
  }
  return found
    .sort((x, y) => y.score - x.score || x.i - y.i || x.j - y.j)
    .slice(0, cap)
    .map(({ i, j, signals, score }) => ({ a: companies[i], b: companies[j], signals, score }));
}
