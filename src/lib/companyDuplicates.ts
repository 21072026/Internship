// The company half of the duplicate scan (#4352): reads one organisation's
// companies and leaves out the pairs somebody ruled out. The comparison is
// src/lib/companyDuplicateRule.ts.
import { prisma } from '@/lib/prisma';
import { findCompanyPairs } from '@/lib/companyDuplicateRule';
import { orderedPair } from '@/lib/duplicateDetection';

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
