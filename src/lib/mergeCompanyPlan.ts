// What a company merge does with every row that names a company (#4352) — the
// same declared inventory as src/lib/mergeUserPlan.ts, for the same reason: the
// merge ends in `company.delete()`, most of what hangs off a company cascades,
// and scripts/test/merge-coverage.test.mjs fails on a column nobody decided.
//
// Pure: type-only imports, so the test can load it.
import type { RepointColumn, UniqueRepoint } from './mergeUserPlan';

export const COMPANY_REPOINT: readonly RepointColumn[] = [
  ['user', 'companyId'],
  ['mentorshipRelation', 'companyId'],
  ['accountNote', 'companyId'],
  ['projectTask', 'companyId'],
  ['companyNeed', 'companyId'],
  ['companyInquiry', 'convertedCompanyId'],
  ['requisition', 'companyId'],
  ['application', 'companyId'],
  ['interviewRequest', 'companyId'],
  ['offer', 'companyId'],
  ['placement', 'companyId'],
  ['project', 'ownerCompanyId'],
  ['externalProfileLink', 'companyId'],
  ['integrationEvent', 'companyId'],
  ['webhook', 'companyId'],
  ['apiKey', 'companyId'],
  ['invitationToken', 'companyId'],
  ['outboundDraft', 'recipientCompanyId'],
  ['aiUsage', 'companyId'],
];

/** The kept company's row wins, the rest moves. */
export const COMPANY_REPOINT_UNIQUE: readonly UniqueRepoint[] = [
  { model: 'companyChannel', column: 'companyId', keys: [['channel']] },
  // One figure per account and day: two for one day are the same report twice.
  { model: 'companyUsage', column: 'companyId', keys: [['date']] },
  { model: 'companyEntitlement', column: 'companyId', keys: [['feature']] },
  { model: 'companyContact', column: 'companyId', keys: [['email']] },
  { model: 'postCampaignRecipient', column: 'companyId', keys: [['campaignId']] },
  { model: 'companyNeedAlert', column: 'companyId', keys: [['menteeId']] },
  { model: 'companyAttributeValue', column: 'companyId', keys: [['attributeId']] },
  { model: 'companyTag', column: 'companyId', keys: [['tagId']] },
  { model: 'companyMembership', column: 'companyId', keys: [['userId']] },
  { model: 'adminScopeGrant', column: 'companyId', keys: [['userId', 'orgId', 'cohortId']] },
];

export const COMPANY_SPECIAL: Readonly<Record<string, string>> = {
  'ContactPermission.companyId': 'mergeContactPermissions(): an objection to advertising on either record stays in force',
  'CompanyInterest.companyId': 'scopeKey embeds the id and is recomputed',
  'CompanyLogo.companyId': 'one per company: the file follows `logoUrl`, whichever side it is taken from',
  'CandidateOutreach.companyId': 'one per person: the answer the person gave wins, a refusal first',
};

export const COMPANY_LEFT: Readonly<Record<string, string>> = {};

/** Fields an admin may take from the absorbed company when both have a value. */
export const COMPANY_CHOICE_FIELDS = [
  'name',
  'contact',
  'country',
  'industry',
  'size',
  'address',
  'websiteUrl',
  'logoUrl',
  'description',
  'about',
  'quota',
  'accountOwnerId',
] as const;
export type CompanyChoiceField = (typeof COMPANY_CHOICE_FIELDS)[number];

/** Filled from the absorbed company when the kept one has none; a group moves together or not at all. */
export const COMPANY_COPY_IF_EMPTY: readonly (readonly string[])[] = [
  ['vatId'],
  ['externalId'],
  ['country'],
  ['industry'],
  ['size'],
  ['address'],
  ['websiteUrl'],
  ['logoUrl'],
  ['description'],
  ['about'],
  ['quota'],
  ['accountOwnerId'],
  ['signupDomain'],
  ['productPlan', 'productPlanAt'],
  ['slug', 'isPublicProfile', 'publicRoles'],
];

export interface PrimaryContact {
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactPosition: string | null;
}
const CONTACT_COLUMNS = ['contactName', 'contactEmail', 'contactPhone', 'contactPosition'] as const;

const text = (v: string | null) => v?.trim() ?? '';

/** The primary contact as one value: a name from one record and a phone from the other is nobody. */
export function contactText(c: PrimaryContact): string | null {
  return CONTACT_COLUMNS.map((k) => text(c[k])).filter(Boolean).join(' · ') || null;
}

/**
 * The kept company's primary contact after the merge, and the other person — who
 * moves to the further contacts instead of disappearing. The same address on both
 * records is one person, whose gaps are filled from the other record.
 */
export function mergeContacts(kept: PrimaryContact, absorbed: PrimaryContact, take: boolean): { primary: PrimaryContact; extra: PrimaryContact | null } {
  if (!contactText(absorbed)) return { primary: kept, extra: null };
  if (!contactText(kept)) return { primary: absorbed, extra: null };
  const [first, second] = take ? [absorbed, kept] : [kept, absorbed];
  const same = (k: 'contactEmail' | 'contactName') => text(first[k]).toLowerCase() === text(second[k]).toLowerCase();
  const onePerson = text(first.contactEmail) && text(second.contactEmail) ? same('contactEmail') : same('contactName') || !text(first.contactName) || !text(second.contactName);
  if (!onePerson) return { primary: first, extra: second };
  const primary = { ...first };
  for (const k of CONTACT_COLUMNS) if (!text(primary[k])) primary[k] = second[k];
  return { primary, extra: null };
}

export interface CompanyFacts {
  id: string;
  externalId: string | null;
  logins: number;
  /** Everything that hangs off it. */
  linked: number;
  createdAt: Date;
}

/** The company the source system knows, then the one people sign in to, then the one with more on it, then the older. */
export function suggestedCompany(a: CompanyFacts, b: CompanyFacts): string {
  const order: ((c: CompanyFacts) => number)[] = [(c) => Number(!!c.externalId), (c) => Number(c.logins > 0), (c) => c.linked, (c) => -c.createdAt.getTime()];
  for (const rank of order) {
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff > 0 ? a.id : b.id;
  }
  return a.id;
}
