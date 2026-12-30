// The company half of the duplicate scan (#4352): reads one organisation's
// companies and leaves out the pairs somebody ruled out. The comparison is
// src/lib/companyDuplicateRule.ts.
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { findCompanyMatches, findCompanyPairs, type CompanySignal } from '@/lib/companyDuplicateRule';
import { orderedPair } from '@/lib/duplicateDetection';
import { PICK_LIMIT, type RecordPick } from '@/lib/recordPick';
import { searchWhere } from '@/lib/searchText';
import { withinTenant, type TenantWhere } from '@/lib/tenantFilter';

const SELECT = {
  id: true,
  name: true,
  country: true,
  vatId: true,
  externalId: true,
  websiteUrl: true,
  signupDomain: true,
  contactName: true,
  contactEmail: true,
  contactPhone: true,
  sampleData: true,
  createdAt: true,
} as const;

/** Companies for picking a pair by hand (#4566): by id, or by what was typed. */
export async function pickableCompanies(tenant: TenantWhere, pick: RecordPick) {
  const wanted: Prisma.CompanyWhereInput = pick.id
    ? { id: pick.id }
    : searchWhere<Prisma.CompanyWhereInput>(pick.q, (text) => [{ name: text }, { contactEmail: text }, { contactName: text }, { websiteUrl: text }]);
  return prisma.company.findMany({ where: withinTenant(wanted, tenant), select: SELECT, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: PICK_LIMIT });
}

export async function scanCompanyPairs(orgId: string | null, { dismissed = false, limit = 200 } = {}) {
  const [companies, ruledOut] = await Promise.all([
    prisma.company.findMany({ where: { orgId }, select: SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    prisma.duplicateDismissal.findMany({ where: { kind: 'COMPANY', orgId }, select: { aId: true, bId: true } }),
  ]);
  const keys = new Set(ruledOut.map((d) => `${d.aId}|${d.bId}`));
  return findCompanyPairs(companies)
    .filter((p) => keys.has(orderedPair(p.a.id, p.b.id).join('|')) === dismissed)
    .slice(0, limit);
}

export interface SimilarCompaniesRefusal {
  error: 'possible_duplicate';
  code: 'possible_duplicate';
  possibleDuplicates: { id: string; name: string; contactEmail: string | null; signals: CompanySignal[] }[];
}

/**
 * The caller's companies that a new one looks like (#4541), as the refusal a
 * route answers with until the admin says "add it anyway"; null when there are
 * none. `where` is the caller's tenant filter.
 */
export async function similarCompaniesRefusal(where: Prisma.CompanyWhereInput, typed: { name: string; contactEmail?: string | null }): Promise<SimilarCompaniesRefusal | null> {
  const companies = await prisma.company.findMany({ where, select: SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const candidate = {
    id: '', name: typed.name, contactEmail: typed.contactEmail || null,
    country: null, vatId: null, externalId: null, websiteUrl: null, signupDomain: null, contactPhone: null, sampleData: false,
  };
  const similar = findCompanyMatches(candidate, companies);
  if (similar.length === 0) return null;
  return {
    error: 'possible_duplicate',
    code: 'possible_duplicate',
    possibleDuplicates: similar.map(({ company: c, signals }) => ({ id: c.id, name: c.name, contactEmail: c.contactEmail, signals })),
  };
}
