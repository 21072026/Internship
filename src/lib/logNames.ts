import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { personHref } from '@/lib/personHref';
import { searchWhere } from '@/lib/searchText';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { idsInLog, type LogName } from '@/lib/logDetailRule';

type Tenant = Awaited<ReturnType<typeof tenantWhere>>;

/**
 * The records an activity or audit row names by id, with the name they carry now
 * and the page they open (#4917). The rows keep ids on purpose: a person who is
 * erased must not live on in a log line. Looked up inside the tenant, so another
 * organization's record, like a deleted one, stays a bare id.
 */
export async function logNames(
  rows: { targetId: string | null; detail: string | null }[],
  tenant: Tenant,
  capabilities: readonly string[],
): Promise<Record<string, LogName>> {
  const ids = [...new Set(rows.flatMap((r) => [...(r.targetId ? [r.targetId] : []), ...idsInLog(r.detail)]))];
  if (ids.length === 0) return {};
  const id = { in: ids };
  const [people, companies, relations, cohorts, projects] = await Promise.all([
    prisma.user.findMany({ where: withinTenant<Prisma.UserWhereInput>({ id }, tenant), select: { id: true, fullName: true, email: true, role: true } }),
    prisma.company.findMany({ where: withinTenant<Prisma.CompanyWhereInput>({ id }, tenant), select: { id: true, name: true } }),
    prisma.mentorshipRelation.findMany({
      where: withinTenant<Prisma.MentorshipRelationWhereInput>({ id }, tenant),
      select: { id: true, mentor: { select: { fullName: true } }, mentee: { select: { id: true, fullName: true, role: true } } },
    }),
    prisma.cohort.findMany({ where: withinTenant<Prisma.CohortWhereInput>({ id }, tenant), select: { id: true, name: true } }),
    prisma.project.findMany({ where: withinTenant<Prisma.ProjectWhereInput>({ id }, tenant), select: { id: true, name: true } }),
  ]);
  const pages = { mentorship: capabilities.includes('mentorship') };
  const names: Record<string, LogName> = {};
  for (const p of people) names[p.id] = { name: p.fullName || p.email, href: personHref('ADMIN', p, pages) };
  for (const c of companies) names[c.id] = { name: c.name, href: `/admin/companies/${c.id}` };
  for (const r of relations) names[r.id] = { name: `${r.mentee.fullName} · ${r.mentor.fullName}`, href: personHref('ADMIN', r.mentee, pages) };
  for (const r of [...cohorts, ...projects]) names[r.id] = { name: r.name, href: null };
  return names;
}

/** The tenant's accounts a typed name or e-mail address means, for a log that stores ids. */
export async function accountIdsMatching(query: string, tenant: Tenant): Promise<string[]> {
  const people = await prisma.user.findMany({
    where: withinTenant<Prisma.UserWhereInput>(searchWhere<Prisma.UserWhereInput>(query, (text) => [{ fullName: text }, { email: text }]), tenant),
    select: { id: true },
    take: 500,
  });
  return people.map((p) => p.id);
}

/** What a typed name means as the target of a row: an id as it stands, else people, their pairings and companies. */
export async function targetIdsMatching(query: string, tenant: Tenant): Promise<string[]> {
  const people = await accountIdsMatching(query, tenant);
  const [relations, companies] = await Promise.all([
    prisma.mentorshipRelation.findMany({ where: withinTenant<Prisma.MentorshipRelationWhereInput>({ menteeId: { in: people } }, tenant), select: { id: true }, take: 500 }),
    prisma.company.findMany({
      where: withinTenant<Prisma.CompanyWhereInput>(searchWhere<Prisma.CompanyWhereInput>(query, (text) => [{ name: text }]), tenant),
      select: { id: true },
      take: 500,
    }),
  ]);
  return [query, ...people, ...relations.map((r) => r.id), ...companies.map((c) => c.id)];
}
