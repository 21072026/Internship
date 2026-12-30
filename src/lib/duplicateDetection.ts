// Duplicate-candidate detection (#841). The same student can enter through
// four doors (CSV import, self-registration, mentor manual entry, public
// application) that historically never checked each other. This module is the
// single shared detector: exact signals on normalized email/phone, fuzzy
// signals on name (+university), Turkish-character safe.
//
// Detection only — merging lives in src/lib/mergeUsers.ts, and nothing here
// ever mutates data. Server-only (imports Prisma); the pure normalizers are
// exported for unit tests.
import { prisma } from '@/lib/prisma';
import { makeScanCache, scanFingerprint } from '@/lib/duplicateScanCache';
import { transliterate } from '@/lib/transliterate';
import { PLACEHOLDER_EMAIL_DOMAIN } from '@/lib/menteeAccount';

// ── Pure normalizers ─────────────────────────────────────────────────────────

// Name key: transliterate FIRST (maps İ→I before any lowercasing — JS
// 'İ'.toLowerCase() yields "i" + a combining dot, two code points, which would
// break equality), then lowercase, then collapse everything non-alphanumeric.
export function normalizeNameKey(name: string): string {
  return transliterate(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

// Phone key: the national digits, compared on the last 10 ("+90 555 123 45 67",
// "05551234567" and "555-123-4567" all key to "5551234567"). With a leading + or
// 00 the country code is unambiguous (E.164 codes are prefix-free), so
// "+49 30 1234567" and "030 1234567" meet as well. Too-short values yield ''
// (never match).
const TWO_DIGIT_CODES = new Set('20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98'.split(' '));
export function normalizePhoneKey(phone: string | null | undefined): string {
  if (!phone) return '';
  let digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return '';
  if (phone.trim().startsWith('+') || digits.startsWith('00')) {
    digits = digits.replace(/^00/, '');
    digits = digits.slice(/^[17]/.test(digits) ? 1 : TWO_DIGIT_CODES.has(digits.slice(0, 2)) ? 2 : 3);
  } else if ((digits.length > 10 && digits.startsWith('90')) || (digits.length > 11 && digits.startsWith('49'))) {
    digits = digits.slice(2);
  }
  // The trunk zero, also as in "+49 (0)30 …".
  return digits.replace(/^0/, '').slice(-10);
}

// Email key: lowercased/trimmed; generated stand-ins (mentor-entered mentees
// get mentee.<slug>.<hex>@import.local, erased accounts erased-<id>@erased.local)
// carry no identity and must never match anything.
export function normalizeEmailKey(email: string | null | undefined): string {
  if (!email) return '';
  const key = email.trim().toLowerCase();
  if (key.endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`) || key.endsWith('@erased.local')) return '';
  return key;
}

// Bounded Levenshtein — bails out early once the distance exceeds `max`.
export function levenshtein(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[n];
}

// ── Matching ─────────────────────────────────────────────────────────────────

export type DuplicateSignal = 'email' | 'phone' | 'name' | 'nameFuzzy' | 'university';

export interface DuplicateInput {
  fullName: string;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  university?: string | null;
}

export interface CandidateRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  whatsapp: string | null;
  university: string | null;
  createdAt: Date;
  isActive: boolean;
}

export interface DuplicateMatch extends CandidateRecord {
  signals: DuplicateSignal[];
  score: number;
}

const SCORE: Record<DuplicateSignal, number> = {
  email: 100,
  phone: 80,
  name: 45,
  nameFuzzy: 30,
  university: 25,
};

// A match must reach this score to be reported. A lone university match (25)
// or a lone fuzzy-name hit on a short name never qualifies by itself.
export const DUPLICATE_SCORE_THRESHOLD = 45;

// One record's normalized keys. The bulk scan compares each record with many
// others, and normalizing (transliteration above all) on every comparison was
// most of its time at 5 000 mentees (#1434) — so the keys are computed once per
// record and compared here. matchSignals() is the same comparison on records.
export interface MatchKeys {
  email: string;
  phones: string[];
  name: string;
  /** Whether the RAW university is present — the university test runs on that, then compares `uni`. */
  hasUniversity: boolean;
  uni: string;
}

export function matchKeysOf(r: DuplicateInput): MatchKeys {
  return {
    email: normalizeEmailKey(r.email),
    phones: [normalizePhoneKey(r.phone), normalizePhoneKey(r.whatsapp)].filter(Boolean),
    name: normalizeNameKey(r.fullName),
    hasUniversity: !!r.university,
    uni: r.university ? normalizeNameKey(r.university) : '',
  };
}

// The comparison itself, on precomputed keys. The ONE place a pair is judged.
export function matchSignalsOnKeys(a: MatchKeys, b: MatchKeys): DuplicateSignal[] {
  const signals: DuplicateSignal[] = [];
  if (a.email && a.email === b.email) signals.push('email');

  if (a.phones.some((p) => b.phones.includes(p))) signals.push('phone');

  if (a.name && a.name === b.name) {
    signals.push('name');
  } else if (a.name.length >= 6 && b.name.length >= 6 && levenshtein(a.name, b.name, 2) <= 2) {
    signals.push('nameFuzzy');
  }

  if ((signals.includes('name') || signals.includes('nameFuzzy')) && a.hasUniversity && b.hasUniversity) {
    if (a.uni === b.uni) signals.push('university');
  }
  return signals;
}

// Compare one input against one existing record. Exported for tests.
export function matchSignals(input: DuplicateInput, other: CandidateRecord): DuplicateSignal[] {
  return matchSignalsOnKeys(matchKeysOf(input), matchKeysOf(other));
}

export function scoreSignals(signals: DuplicateSignal[]): number {
  return signals.reduce((sum, s) => sum + SCORE[s], 0);
}

export const CANDIDATE_SELECT = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
  whatsapp: true,
  university: true,
  createdAt: true,
  isActive: true,
} as const;

// Possible duplicates of `input` among the org's MENTEEs. Used by the creation
// paths (pre-flight / report-only) and by the admin check endpoint. Org-scoped:
// records from other tenants are never compared (null org matches null org).
//
// WORLDS (#2590): that scoping is what keeps this correct now that one person
// can hold an account in each product under the SAME address. A candidate whose
// twin lives in the other world (another organization, another product) is not
// a duplicate — it is the same human being in two deliberately separate books —
// and reporting it would invite an admin to merge them, which destroys exactly
// the separation the model exists for. Two safeguards, both by organization:
// this query only ever reads ONE org's rows, so an other-world account is not
// even loaded; and `mergeUsers` refuses a pair from different organizations
// (`org_mismatch`). Do not widen either to "same e-mail anywhere".
export async function findPossibleDuplicates(
  input: DuplicateInput & { orgId: string | null; excludeId?: string },
): Promise<DuplicateMatch[]> {
  const pool = await loadDuplicatePool(input.orgId, input.excludeId);
  return rankDuplicates(input, pool);
}

/** The org's MENTEEs as compared by `rankDuplicates` — one query for a whole batch. */
export async function loadDuplicatePool(orgId: string | null, excludeId?: string): Promise<CandidateRecord[]> {
  return prisma.user.findMany({
    where: {
      role: 'MENTEE',
      orgId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: CANDIDATE_SELECT,
  });
}

// The comparison itself, without the query. A caller checking many inputs
// against the same org — the CSV import (#1432), whose per-row query made a
// 150-row dry run take 2.5 s — loads the pool once and ranks each row here.
export function rankDuplicates(input: DuplicateInput, pool: CandidateRecord[]): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  const inputKeys = matchKeysOf(input);
  for (const other of pool) {
    const signals = matchSignalsOnKeys(inputKeys, matchKeysOf(other));
    const score = scoreSignals(signals);
    if (score >= DUPLICATE_SCORE_THRESHOLD) matches.push({ ...other, signals, score });
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, 10);
}

/**
 * rankDuplicates() for a whole file (#4371): the pool is indexed once by the
 * same blocking keys as the scan below, so a 5 000-row list against 5 000
 * records compares the few that could match instead of 25 million pairs.
 */
export function duplicateLookup(pool: CandidateRecord[]): (input: DuplicateInput) => DuplicateMatch[] {
  const index = new Map<string, CandidateRecord[]>();
  for (const record of pool) {
    for (const key of lookupKeys(record)) {
      const bucket = index.get(key);
      if (bucket) bucket.push(record);
      else index.set(key, [record]);
    }
  }
  // rankDuplicates keeps the pool's order among equal scores.
  const position = new Map(pool.map((r, i) => [r.id, i]));
  return (input) => {
    const near = new Set(lookupKeys(input).flatMap((key) => index.get(key) ?? []));
    return rankDuplicates(input, [...near].sort((a, b) => position.get(a.id)! - position.get(b.id)!));
  };
}

function lookupKeys(r: DuplicateInput): string[] {
  const { exact, uni, name } = blockingKeys(matchKeysOf(r));
  return uni ? [...exact, ...[...deletionVariants(name)].map((v) => `${uni}|${v}`)] : exact;
}

export interface DuplicatePair {
  a: CandidateRecord;
  b: CandidateRecord;
  signals: DuplicateSignal[];
  score: number;
}

// Which pairs are worth comparing at all (#1436). A pair reaches the threshold
// (45) through exactly one of four doors, and each door is an EQUALITY on a
// normalized key — so every qualifying pair shares at least one bucket:
//   email 100  → the same `email:` key
//   phone  80  → the same `phone:` key (either of the two numbers)
//   name   45  → the same `name:` key
//   nameFuzzy + university 30+25 → the same `uni:` key; a fuzzy name alone is
//              30 and never qualifies, and the university signal is only ever
//              awarded on top of a name signal.
// A `uni:` bucket is not small: an org that serves one university has ONE
// bucket holding every mentee, and comparing inside it by name length alone
// took 12 s at 5 000 mentees. So inside a university the fuzzy door is blocked
// again, on the deletion neighbourhood of the name key (SymSpell): if
// Levenshtein(a, b) ≤ 2, deleting at most two characters from each yields a
// common string (a substitution is a deletion on both sides, an insertion a
// deletion on the other), so every such pair shares a `uni + variant` key.
// Nothing here changes WHAT counts as a duplicate — matchSignals/scoreSignals
// still decide every pair — only which pairs are handed to them. Lossless by
// construction, and pinned by e2e/duplicate-blocking.unit.spec.ts against the
// all-pairs scan.
function blockingKeys(k: MatchKeys): { exact: string[]; uni: string | null; name: string } {
  const exact: string[] = [];
  if (k.email) exact.push(`email:${k.email}`);
  for (const phone of new Set(k.phones)) exact.push(`phone:${phone}`);
  const name = k.name;
  if (name) exact.push(`name:${name}`);
  // Mirrors matchSignals: the university test runs on the RAW values being
  // present, then compares normalized keys — which may both be '' — so the
  // bucket key is the normalized value whenever the raw one is non-empty.
  const uni = name.length >= 6 && k.hasUniversity ? `uni:${k.uni}` : null;
  return { exact, uni, name };
}

// Every string reachable from `s` by deleting at most two characters.
function deletionVariants(s: string): Set<string> {
  const out = new Set<string>([s]);
  for (let i = 0; i < s.length; i++) {
    const one = s.slice(0, i) + s.slice(i + 1);
    out.add(one);
    for (let j = i; j < one.length; j++) out.add(one.slice(0, j) + one.slice(j + 1));
  }
  return out;
}

interface FoundPair {
  i: number;
  j: number;
  signals: DuplicateSignal[];
  score: number;
}

// How many candidate pairs are handed to matchSignals between two yields.
const STEP = 2_000;

// The walk itself, as a generator that yields every STEP comparisons so the
// async caller can hand the event loop back (#1436: the scan ran on the request
// thread and held /api/health for seconds). The sync caller just drains it.
function* walkDuplicatePairs(users: CandidateRecord[]): Generator<void, FoundPair[]> {
  const exactBuckets = new Map<string, number[]>();
  // university → name-key variant → the users holding it
  const fuzzyBuckets = new Map<string, Map<string, number[]>>();
  const names: string[] = [];
  const push = (map: Map<string, number[]>, key: string, i: number) => {
    const bucket = map.get(key);
    if (bucket) bucket.push(i);
    else map.set(key, [i]);
  };
  // Every record's keys, once (#1434): blocking and judging both read these.
  const keys = users.map(matchKeysOf);
  for (let i = 0; i < users.length; i++) {
    const { exact, uni, name } = blockingKeys(keys[i]);
    names[i] = name;
    for (const key of exact) push(exactBuckets, key, i);
    if (uni) {
      let variants = fuzzyBuckets.get(uni);
      if (!variants) fuzzyBuckets.set(uni, (variants = new Map()));
      for (const variant of deletionVariants(name)) push(variants, variant, i);
    }
    // ~80 variants per name: indexing is the expensive half, so it may yield
    // after every user (the async driver still only yields every ~10 ms).
    yield;
  }

  const seen = new Set<number>();
  const found: FoundPair[] = [];
  let work = 0;
  // Returns true when the pair had not been seen yet.
  const claim = (i: number, j: number) => {
    const id = i * users.length + j;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  };
  const decide = (i: number, j: number) => {
    const signals = matchSignalsOnKeys(keys[i], keys[j]);
    const score = scoreSignals(signals);
    if (score >= DUPLICATE_SCORE_THRESHOLD) found.push({ i, j, signals, score });
  };

  for (const bucket of exactBuckets.values()) {
    for (let a = 0; a < bucket.length; a++) {
      for (let b = a + 1; b < bucket.length; b++) {
        if (claim(bucket[a], bucket[b])) decide(bucket[a], bucket[b]);
        if (++work % STEP === 0) yield;
      }
    }
  }
  // In a university+variant bucket the only door left is the fuzzy name, so
  // the precomputed keys are checked first with the same bounded Levenshtein
  // matchSignals uses; only a pair that passes is handed to matchSignals (which
  // still decides). Equal keys were already compared in their `name:` bucket.
  for (const variants of fuzzyBuckets.values()) {
    for (const bucket of variants.values()) {
      for (let a = 0; a < bucket.length; a++) {
        for (let b = a + 1; b < bucket.length; b++) {
          const x = bucket[a];
          const y = bucket[b];
          if (names[x] !== names[y] && claim(x, y) && levenshtein(names[x], names[y], 2) <= 2) decide(x, y);
          if (++work % STEP === 0) yield;
        }
      }
    }
  }
  return found;
}

function rankPairs(users: CandidateRecord[], found: FoundPair[], cap: number): DuplicatePair[] {
  return found
    .sort((x, y) => y.score - x.score || x.i - y.i || x.j - y.j)
    .slice(0, cap)
    .map(({ i, j, signals, score }) => ({ a: users[i], b: users[j], signals, score }));
}

/**
 * Every suspicious pair among `users`, strongest first, capped. Pure — the
 * scan and its test share it. Ordering is exactly the old all-pairs scan's:
 * score descending, then the pair's position in `users` (i, then j).
 */
export function findDuplicatePairs(users: CandidateRecord[], cap = 200): DuplicatePair[] {
  const walk = walkDuplicatePairs(users);
  let step = walk.next();
  while (!step.done) step = walk.next();
  return rankPairs(users, step.value, cap);
}

/** The same result as findDuplicatePairs, handing the event loop back every ~10 ms. */
export async function findDuplicatePairsYielding(users: CandidateRecord[], cap = 200): Promise<DuplicatePair[]> {
  const walk = walkDuplicatePairs(users);
  let slice = performance.now();
  let step = walk.next();
  while (!step.done) {
    if (performance.now() - slice > 10) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      slice = performance.now();
    }
    step = walk.next();
  }
  return rankPairs(users, step.value, cap);
}

// One-time/bulk scan: every suspicious MENTEE pair in the org, strongest first.
// Used to compare every pair in JS — ~n²/2 matchSignals calls on the request
// thread, which at 1 000 mentees blocked the whole process for seconds (#1436).
// The blocking in findDuplicatePairs compares only pairs that could qualify.
// Repeat visits reuse the last result while the org's mentee rows are
// unchanged (#1434, src/lib/duplicateScanCache.ts): one indexed aggregate
// instead of a full read and scan. Pinned to globalThis so a dev reload keeps it.
const scanCache = ((globalThis as { __duplicateScanCache?: ReturnType<typeof makeScanCache<DuplicatePair[]>> })
  .__duplicateScanCache ??= makeScanCache<DuplicatePair[]>());

// Pairs an admin ruled out leave the list AFTER the scan (#4331), so the cached
// result stays valid when one is dismissed or restored; the scan therefore keeps
// more than it shows, or 200 dismissed pairs would empty the page.
const SCAN_CAP = 1_000;

export async function scanDuplicatePairs(orgId: string | null, { dismissed = false, limit = 200 } = {}): Promise<DuplicatePair[]> {
  const [pairs, ruledOut] = await Promise.all([
    scanAllPairs(orgId, SCAN_CAP),
    prisma.duplicateDismissal.findMany({ where: { kind: 'USER', orgId }, select: { aId: true, bId: true } }),
  ]);
  const keys = new Set(ruledOut.map((d) => `${d.aId}|${d.bId}`));
  return pairs.filter((p) => keys.has(orderedPair(p.a.id, p.b.id).join('|')) === dismissed).slice(0, limit);
}

/** One pair, one spelling: the smaller id first (`DuplicateDismissal`). */
export function orderedPair(x: string, y: string): [string, string] {
  return x < y ? [x, y] : [y, x];
}

async function scanAllPairs(orgId: string | null, cap: number): Promise<DuplicatePair[]> {
  const where = { role: 'MENTEE' as const, orgId };
  const groups = await prisma.user.groupBy({ by: ['isActive'], where, _count: { _all: true }, _max: { updatedAt: true } });
  const fingerprint = scanFingerprint(
    groups.map((g) => ({ isActive: g.isActive, count: g._count._all, latestUpdatedAt: g._max.updatedAt })),
    cap,
  );
  const orgKey = orgId ?? '\u0000none';
  const cached = scanCache.get(orgKey, fingerprint, Date.now());
  if (cached) return cached;

  const users = await prisma.user.findMany({
    where,
    select: CANDIDATE_SELECT,
    orderBy: { createdAt: 'asc' },
  });
  const pairs = await findDuplicatePairsYielding(users, cap);
  scanCache.set(orgKey, fingerprint, pairs, Date.now());
  return pairs;
}
