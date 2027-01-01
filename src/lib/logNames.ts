import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { accountHref, documentOwnerHref, inquiryHref } from '@/lib/adminNoticeLinks';
import { personHref } from '@/lib/personHref';
import { searchWhere } from '@/lib/searchText';
import { requiredOrgTenant, tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { idsInLog, type LogName } from '@/lib/logDetailRule';

type Tenant = Awaited<ReturnType<typeof tenantWhere>>;

type Named = LogName & { id: string };
type Pages = { mentorship: boolean };
const PERSON = { select: { id: true, fullName: true, role: true } } as const;
const hiring = (r: { id: string; mentee: { fullName: string }; requisition: { id: string; title: string } }): Named => ({
  id: r.id, name: `${r.mentee.fullName} · ${r.requisition.title}`, href: `/admin/requisitions/${r.requisition.id}`,
});

/**
 * Kinds of record a row can be about besides people, pairings and companies, by
 * the row's `targetType` (the writers spell it three ways: `typeKey()`). Each is
 * read only when a row names that kind.
 */
const BY_TYPE: Record<string, (id: { in: string[] }, tenant: Tenant, pages: Pages) => Promise<Named[]>> = {
  companyinquiry: async (id, tenant) =>
    (await prisma.companyInquiry.findMany({ where: withinTenant<Prisma.CompanyInquiryWhereInput>({ id }, tenant), select: { id: true, companyName: true } }))
      .map((r) => ({ id: r.id, name: r.companyName, href: inquiryHref(r.companyName) })),
  mentorapplication: async (id, tenant) =>
    (await prisma.mentorApplication.findMany({ where: withinTenant<Prisma.MentorApplicationWhereInput>({ id }, tenant), select: { id: true, fullName: true } }))
      .map((r) => ({ id: r.id, name: r.fullName, href: `/admin/mentor-applications/${r.id}` })),
  application: async (id, tenant) =>
    (await prisma.application.findMany({ where: withinTenant<Prisma.ApplicationWhereInput>({ id }, requiredOrgTenant(tenant)), select: { id: true, mentee: PERSON, requisition: { select: { id: true, title: true } } } })).map(hiring),
  interviewrequest: async (id, tenant) =>
    (await prisma.interviewRequest.findMany({ where: withinTenant<Prisma.InterviewRequestWhereInput>({ id }, requiredOrgTenant(tenant)), select: { id: true, mentee: PERSON, requisition: { select: { id: true, title: true } } } })).map(hiring),
  offer: async (id, tenant, pages) =>
    (await prisma.offer.findMany({ where: withinTenant<Prisma.OfferWhereInput>({ id }, tenant), select: { id: true, relation: { select: { mentee: PERSON } } } }))
      .map((r) => ({ id: r.id, name: r.relation.mentee.fullName, href: accountHref(r.relation.mentee, pages) })),
  placement: async (id, tenant, pages) =>
    (await prisma.placement.findMany({ where: withinTenant<Prisma.PlacementWhereInput>({ id }, requiredOrgTenant(tenant)), select: { id: true, mentee: PERSON } }))
      .map((r) => ({ id: r.id, name: r.mentee.fullName, href: accountHref(r.mentee, pages) })),
  candidateoutreach: async (id, tenant, pages) =>
    (await prisma.candidateOutreach.findMany({ where: withinTenant<Prisma.CandidateOutreachWhereInput>({ id }, requiredOrgTenant(tenant)), select: { id: true, mentee: PERSON } }))
      .map((r) => ({ id: r.id, name: r.mentee.fullName, href: accountHref(r.mentee, pages) })),
  mentorshiprequest: async (id, tenant, pages) =>
    (await prisma.mentorshipRequest.findMany({ where: { id, mentee: withinTenant<Prisma.UserWhereInput>({}, tenant) }, select: { id: true, mentee: PERSON } }))
      .map((r) => ({ id: r.id, name: r.mentee.fullName, href: accountHref(r.mentee, pages) })),
  evaluation: async (id, tenant, pages) =>
    (await prisma.evaluation.findMany({ where: { id, relation: withinTenant<Prisma.MentorshipRelationWhereInput>({}, tenant) }, select: { id: true, relation: { select: { mentee: PERSON } } } }))
      .flatMap((r) => (r.relation ? [{ id: r.id, name: r.relation.mentee.fullName, href: accountHref(r.relation.mentee, pages) }] : [])),
  document: async (id, tenant) =>
    (await prisma.document.findMany({ where: { id, owner: withinTenant<Prisma.UserWhereInput>({}, tenant) }, select: { id: true, title: true, owner: PERSON } }))
      .map((r) => ({ id: r.id, name: r.owner ? `${r.title} · ${r.owner.fullName}` : r.title, href: documentOwnerHref(r.owner) })),
  newsletter: async (id, tenant) =>
    (await prisma.newsletter.findMany({ where: withinTenant<Prisma.NewsletterWhereInput>({ id }, tenant), select: { id: true, subject: true } }))
      .map((r) => ({ id: r.id, name: r.subject, href: '/admin/newsletters' })),
  automationrule: async (id, tenant) =>
    (await prisma.automationRule.findMany({ where: withinTenant<Prisma.AutomationRuleWhereInput>({ id }, tenant), select: { id: true, name: true } }))
      .map((r) => ({ ...r, href: null })),
  nudgerule: async (id, tenant) =>
    (await prisma.nudgeRule.findMany({ where: withinTenant<Prisma.NudgeRuleWhereInput>({ id }, tenant), select: { id: true, name: true } }))
      .map((r) => ({ ...r, href: `/admin/nudges/${r.id}` })),
  programevent: async (id, tenant) =>
    (await prisma.programEvent.findMany({ where: withinTenant<Prisma.ProgramEventWhereInput>({ id }, tenant), select: { id: true, title: true } }))
      .map((r) => ({ id: r.id, name: r.title, href: null })),
  postcampaign: async (id, tenant) =>
    (await prisma.postCampaign.findMany({ where: withinTenant<Prisma.PostCampaignWhereInput>({ id }, tenant), select: { id: true, name: true } }))
      .map((r) => ({ ...r, href: null })),
  source: async (id, tenant) =>
    (await prisma.source.findMany({ where: withinTenant<Prisma.SourceWhereInput>({ id }, tenant), select: { id: true, name: true } }))
      .map((r) => ({ ...r, href: null })),
  rosterfeed: async (id, tenant) =>
    (await prisma.rosterFeed.findMany({ where: withinTenant<Prisma.RosterFeedWhereInput>({ id }, requiredOrgTenant(tenant)), select: { id: true, name: true } }))
      .map((r) => ({ ...r, href: null })),
};
const typeKey = (type: string) => type.replace(/_/g, '').toLowerCase();

/**
 * The records an activity or audit row names by id, with the name they carry now
 * and the page they open (#4917). The rows keep ids on purpose: a person who is
 * erased must not live on in a log line. Looked up inside the tenant, so another
 * organization's record, like a deleted one, stays a bare id.
 */
export async function logNames(
  rows: { targetId: string | null; targetType?: string | null; detail: string | null }[],
  tenant: Tenant,
  capabilities: readonly string[],
): Promise<Record<string, LogName>> {
  const ids = [...new Set(rows.flatMap((r) => [...(r.targetId ? [r.targetId] : []), ...idsInLog(r.detail)]))];
  if (ids.length === 0) return {};
  const id = { in: ids };
  const pages = { mentorship: capabilities.includes('mentorship') };
  const byType = new Map<string, string[]>();
  for (const { targetType, targetId } of rows) {
    const key = typeKey(targetType ?? '');
    if (targetId && Object.hasOwn(BY_TYPE, key)) byType.set(key, [...(byType.get(key) ?? []), targetId]);
  }
  const others = await Promise.all([...byType].map(([key, list]) => BY_TYPE[key]({ in: [...new Set(list)] }, tenant, pages)));
  const [people, companies, relations, cohorts, projects, orgs] = await Promise.all([
    prisma.user.findMany({ where: withinTenant<Prisma.UserWhereInput>({ id }, tenant), select: { id: true, fullName: true, email: true, role: true } }),
    prisma.company.findMany({ where: withinTenant<Prisma.CompanyWhereInput>({ id }, tenant), select: { id: true, name: true } }),
    prisma.mentorshipRelation.findMany({
      where: withinTenant<Prisma.MentorshipRelationWhereInput>({ id }, tenant),
      select: { id: true, mentor: { select: { fullName: true } }, mentee: { select: { id: true, fullName: true, role: true } } },
    }),
    prisma.cohort.findMany({ where: withinTenant<Prisma.CohortWhereInput>({ id }, tenant), select: { id: true, name: true } }),
    prisma.project.findMany({ where: withinTenant<Prisma.ProjectWhereInput>({ id }, tenant), select: { id: true, name: true } }),
    // The organization itself (an export, its stages): only the reader's own.
    prisma.organization.findMany({ where: { id, users: { some: withinTenant<Prisma.UserWhereInput>({}, tenant) } }, select: { id: true, name: true } }),
  ]);
  const names: Record<string, LogName> = {};
  for (const list of others) for (const { id: key, ...named } of list) names[key] = named;
  for (const p of people) names[p.id] = { name: p.fullName || p.email, href: personHref('ADMIN', p, pages) };
  for (const c of companies) names[c.id] = { name: c.name, href: `/admin/companies/${c.id}` };
  for (const r of relations) names[r.id] = { name: `${r.mentee.fullName} · ${r.mentor.fullName}`, href: personHref('ADMIN', r.mentee, pages) };
  for (const r of [...cohorts, ...projects, ...orgs]) names[r.id] = { name: r.name, href: null };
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

/**
 * Everything a record page calls its own history: the record, the pairings it is
 * part of, and what hangs off it (documents, applications, interviews, offers,
 * placements, the request a company came from).
 */
export async function recordTargetIds(id: string, tenant: Tenant): Promise<string[]> {
  const page = { select: { id: true }, take: 500 } as const;
  const [relations, ...rest] = await Promise.all([
    prisma.mentorshipRelation.findMany({ where: withinTenant<Prisma.MentorshipRelationWhereInput>({ OR: [{ menteeId: id }, { mentorId: id }] }, tenant), ...page }),
    prisma.application.findMany({ where: withinTenant<Prisma.ApplicationWhereInput>({ OR: [{ menteeId: id }, { companyId: id }] }, requiredOrgTenant(tenant)), ...page }),
    prisma.interviewRequest.findMany({ where: withinTenant<Prisma.InterviewRequestWhereInput>({ OR: [{ menteeId: id }, { companyId: id }] }, requiredOrgTenant(tenant)), ...page }),
    prisma.offer.findMany({ where: withinTenant<Prisma.OfferWhereInput>({ OR: [{ relation: { menteeId: id } }, { companyId: id }] }, tenant), ...page }),
    prisma.placement.findMany({ where: withinTenant<Prisma.PlacementWhereInput>({ OR: [{ menteeId: id }, { companyId: id }] }, requiredOrgTenant(tenant)), ...page }),
    prisma.companyInquiry.findMany({ where: withinTenant<Prisma.CompanyInquiryWhereInput>({ convertedCompanyId: id }, tenant), ...page }),
    prisma.document.findMany({ where: { ownerId: id, owner: withinTenant<Prisma.UserWhereInput>({}, tenant) }, ...page }),
  ]);
  return [id, ...[relations, ...rest].flatMap((list) => list.map((r) => r.id))];
}

/** What a typed name means as the target of a row: an id as it stands, else people, their pairings, companies, and who wrote in. */
export async function targetIdsMatching(query: string, tenant: Tenant): Promise<string[]> {
  const people = await accountIdsMatching(query, tenant);
  const [relations, companies, inquiries, applicants] = await Promise.all([
    prisma.mentorshipRelation.findMany({ where: withinTenant<Prisma.MentorshipRelationWhereInput>({ menteeId: { in: people } }, tenant), select: { id: true }, take: 500 }),
    prisma.company.findMany({
      where: withinTenant<Prisma.CompanyWhereInput>(searchWhere<Prisma.CompanyWhereInput>(query, (text) => [{ name: text }]), tenant),
      select: { id: true },
      take: 500,
    }),
    prisma.companyInquiry.findMany({
      where: withinTenant<Prisma.CompanyInquiryWhereInput>(searchWhere<Prisma.CompanyInquiryWhereInput>(query, (text) => [{ companyName: text }]), tenant),
      select: { id: true },
      take: 500,
    }),
    prisma.mentorApplication.findMany({
      where: withinTenant<Prisma.MentorApplicationWhereInput>(searchWhere<Prisma.MentorApplicationWhereInput>(query, (text) => [{ fullName: text }]), tenant),
      select: { id: true },
      take: 500,
    }),
  ]);
  return [query, ...people, ...[relations, companies, inquiries, applicants].flatMap((list) => list.map((r) => r.id))];
}
