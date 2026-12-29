// The rules of a merge an admin can see and choose (#4331): which profile fields
// are offered side by side, which record is suggested to keep, and when the kept
// record takes over the other one's login. Pure — the page, the preview route
// and mergeUsers() read the same answers.

/**
 * Fields an admin may take from the absorbed record when both have a value.
 * Never the e-mail address: that is a login, and choosing it here would hand
 * the kept account to whoever owns the other mailbox (see inheritsLogin()).
 */
export const MERGE_CHOICE_FIELDS = [
  'fullName',
  'phone',
  'whatsapp',
  'city',
  'country',
  'birthDate',
  'university',
  'department',
  'graduationYear',
  'targetPosition',
  'linkedinUrl',
  'githubUrl',
  'portfolioUrl',
  'bio',
  'interests',
  'referralSource',
  'companyId',
  'sourceId',
] as const;
export type MergeChoiceField = (typeof MERGE_CHOICE_FIELDS)[number];

export function hasValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== '';
}

const comparable = (value: unknown) => (value instanceof Date ? value.getTime() : typeof value === 'string' ? value.trim() : value);

export type FieldComparison = 'same' | 'only_a' | 'only_b' | 'differs';

/** null when neither record has the field — there is nothing to show. */
export function compareField(a: unknown, b: unknown): FieldComparison | null {
  const [inA, inB] = [hasValue(a), hasValue(b)];
  if (!inA && !inB) return null;
  if (!inB) return 'only_a';
  if (!inA) return 'only_b';
  return comparable(a) === comparable(b) ? 'same' : 'differs';
}

export interface MergeRecordFacts {
  id: string;
  /** Somebody can sign in: a real address and a password that was set. */
  hasLogin: boolean;
  isActive: boolean;
  /** An ACTIVE mentorship / open deal. */
  hasActiveRelation: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
}

/**
 * The record suggested to keep: the one the person signs in to, then an active
 * one, then the one being worked with, then the one used last, then the older.
 */
export function suggestedKeeper(a: MergeRecordFacts, b: MergeRecordFacts): string {
  const order: ((r: MergeRecordFacts) => number)[] = [
    (r) => Number(r.hasLogin),
    (r) => Number(r.isActive),
    (r) => Number(r.hasActiveRelation),
    (r) => r.lastLoginAt?.getTime() ?? 0,
    (r) => -r.createdAt.getTime(),
  ];
  for (const rank of order) {
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff > 0 ? a.id : b.id;
  }
  return a.id;
}

interface LoginFacts {
  email: string;
  password: string;
}

const STAND_IN = '@import.local';
const ERASED = '@erased.local';
const isStandIn = (email: string) => email.toLowerCase().endsWith(STAND_IN);

/**
 * The kept record takes over the absorbed one's login — only when it has none
 * itself: a generated address nobody reads and a password sentinel ('!…', never
 * a bcrypt hash, src/lib/menteeAccount.ts). An account somebody can already sign
 * in to is never re-addressed by a merge.
 */
export function inheritsLogin(kept: LoginFacts, absorbed: LoginFacts): boolean {
  return (
    isStandIn(kept.email) &&
    kept.password.startsWith('!') &&
    !isStandIn(absorbed.email) &&
    !absorbed.email.toLowerCase().endsWith(ERASED)
  );
}
