import { NextResponse } from 'next/server';
import type { Session } from 'next-auth';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { personHref } from '@/lib/personHref';
import type { VerticalCapability } from '@/lib/verticals';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface, salesLeadHref } from '@/lib/salesSurface';
import { salesBookScope, salesTeamReadAllowed } from '@/lib/salesBook';
import { likeLiteral, searchRank, searchSpellings, searchWhere, searchWords, matchesSearch } from '@/lib/searchText';
import { attributeTextWhere } from '@/lib/orgAttributesRule';
import { realEmail } from '@/lib/leadEmail';
import type { Prisma } from '@prisma/client';
import { LEAD_ADDRESS_SELECT, leadAddress, leadAddressWhere, leadContactWhere } from '@/lib/leadContact';

const USER_LIMIT = 8;
const COMPANY_LIMIT = 5;
/** Per kind: open roles, cohorts, projects, postal campaigns. */
const RECORD_LIMIT = 3;
/** Rows read before ranking, per limit shown. */
const POOL = 3;

/**
 * Titles that BEGIN with the query's first word, or hold a word that does. Read
 * next to the plain search, whose rows come back in alphabetical order: without
 * it "ali" fills the box with Alina, Natalia and Rosalie before it reaches Ali.
 */
const titleStarts = (q: string) =>
  searchSpellings(searchWords(q)[0] ?? '').flatMap((s) => [{ startsWith: likeLiteral(s) }, { contains: ` ${likeLiteral(s)}` }]);

/** The two reads as one list: no row twice, the best title first, then by name. */
function ranked<T extends { id: string }>(q: string, rows: T[], title: (row: T) => string, limit: number): T[] {
  const unique = [...new Map(rows.map((r) => [r.id, r])).values()];
  return unique
    .map((row) => ({ row, rank: searchRank(q, title(row)) }))
    .sort((a, b) => a.rank - b.rank || title(a.row).localeCompare(title(b.row)))
    .slice(0, limit)
    .map((r) => r.row);
}

/** One person in the results. `href` is the page the CALLER may open for them. */
interface UserHit {
  id: string;
  fullName: string;
  email: string;
  role: string;
  relationId: string | null;
  /** The account behind a sales lead, shown instead of an e-mail address. */
  company?: string | null;
  href: string;
}

/** A record an admin opens by its name: an open role, a cohort, a project, a postal campaign. */
interface RecordHit {
  id: string;
  name: string;
  kind: 'requisition' | 'cohort' | 'project' | 'campaign';
  href: string;
}

// GET ?q= — global search over people and companies, by the one search rule
// (src/lib/searchText.ts), the best title first. An admin also finds a person by
// phone number or account, an account by the people to call there (`contact` then
// says who matched), and the organization's roles, cohorts, projects and postal
// campaigns by name — only of the modules its vertical has.
// Admins search everyone; mentors search their own mentees; a sales rep searches
// the leads and accounts they may open (#4143). `?surface=sales` asks for that
// last form as an ADMIN who also sells: it only ever narrows, and it is honoured
// only where the sales surface exists.
export async function GET(request: Request) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'user.read', { request });
  if ('error' in gate) return gate.error;
  const { session, admin } = gate;
  return await withTenantScope(session, async () => {
    const params = new URL(request.url).searchParams;
    const q = (params.get('q') || '').trim();
    if (q.length < 2) return NextResponse.json({ users: [], companies: [] });

    const isMentor = session.user.role === 'MENTOR';
    const capabilities = await shellCapabilities(session.user.orgId);
    if (
      (isMentor || params.get('surface') === 'sales') &&
      hasSalesSurface(session.user.role, capabilities)
    ) {
      return NextResponse.json(await searchSalesBook(session, q));
    }

    const userWhere: Prisma.UserWhereInput = searchWhere<Prisma.UserWhereInput>(q, (text) => [
      { fullName: text },
      { email: text },
      ...(admin ? [{ phone: text }, { company: { name: text } }, ...leadAddressWhere(text), attributeTextWhere(text)] : []),
    ]);
    if (isMentor) {
      userWhere.role = 'MENTEE';
      userWhere.menteeRelations = { some: { mentorId: session.user.id } };
    }

    // The caller's own tenant, by hand (#2542 — src/lib/tenantFilter.ts): the
    // middleware injects nothing while MT_ENFORCE_ISOLATION is off, and this box
    // matches on NAME AND E-MAIL. Since one person can hold an account in each
    // world under the same address (#2590), an unscoped search for that address
    // would hand an admin of one product the person's account in the other —
    // its existence, name and role — which is precisely what the separation
    // exists to keep apart. Companies are tenant data too. A no-op for a
    // single-tenant deployment (every row is the default org's).
    const tenant = await tenantWhere(session);

    const starts = titleStarts(q);
    const userSelect = {
      id: true, fullName: true, email: true, role: true, isActive: true,
      ...LEAD_ADDRESS_SELECT,
      menteeRelations: { ...LEAD_ADDRESS_SELECT.menteeRelations, where: isMentor ? { mentorId: session.user.id } : { contactId: { not: null } }, select: { id: true, contact: { select: { email: true } } } },
    } satisfies Prisma.UserSelect;
    const companyWhere = searchWhere<Prisma.CompanyWhereInput>(q, (text) => [
      { name: text }, { contactEmail: text }, { contactName: text }, { contactPhone: text },
      { contacts: { some: { OR: [{ name: text }, { email: text }, { phone: text }] } } },
      attributeTextWhere(text),
    ]);
    const companySelect = { id: true, name: true, contactName: true, contactEmail: true, contactPhone: true, contacts: { select: { name: true, email: true, phone: true } }, attributeValues: { where: { attribute: { type: 'TEXT' } }, select: { value: true } } } satisfies Prisma.CompanySelect;
    const [userRows, companyRows, records] = await Promise.all([
      Promise.all([
        prisma.user.findMany({
          where: withinTenant<Prisma.UserWhereInput>({ AND: [userWhere, { OR: starts.map((fullName) => ({ fullName })) }] }, tenant),
          select: userSelect,
          take: USER_LIMIT * POOL,
          orderBy: { fullName: 'asc' },
        }),
        prisma.user.findMany({ where: withinTenant(userWhere, tenant), select: userSelect, take: USER_LIMIT * POOL, orderBy: { fullName: 'asc' } }),
      ]),
      admin
        ? Promise.all([
            prisma.company.findMany({
              where: withinTenant<Prisma.CompanyWhereInput>({ AND: [companyWhere, { OR: starts.map((name) => ({ name })) }] }, tenant),
              select: companySelect,
              take: COMPANY_LIMIT * POOL,
              orderBy: { name: 'asc' },
            }),
            prisma.company.findMany({ where: withinTenant(companyWhere, tenant), select: companySelect, take: COMPANY_LIMIT * POOL, orderBy: { name: 'asc' } }),
          ])
        : Promise.resolve([]),
      admin ? searchRecords(q, tenant, resolveOrgId(session) ?? (await defaultOrgId()), capabilities) : Promise.resolve([]),
    ]);
    const users = ranked(q, userRows.flat(), (u) => u.fullName, USER_LIMIT);
    const companies = ranked(q, companyRows.flat(), (c) => c.name, COMPANY_LIMIT);

    const usersOut: UserHit[] = users.map((u) => {
      const relationId = isMentor ? (u.menteeRelations[0]?.id ?? null) : null;
      return {
        id: u.id,
        fullName: u.fullName,
        // A marketing lead's own row holds a stand-in address; show the real one.
        email: realEmail(u.email, leadAddress(u)) ?? '',
        role: u.role,
        relationId,
        href: relationId
          ? `/mentor/mentees/${relationId}`
          // The one rule for a person's own page; a rep or a company account has none, so the user list.
          : personHref('ADMIN', u, { mentorship: capabilities.includes('mentorship') }) ?? `/admin/users?search=${encodeURIComponent(u.email)}${u.isActive ? '' : '&view=ARCHIVED'}`,
      };
    });

    return NextResponse.json({
      users: usersOut,
      companies: companies.map((c) => ({ id: c.id, name: c.name, contact: matchedContact(q, c), href: `/admin/companies/${c.id}` })),
      records,
    });
  });
}

/** The person at the account, or the value of its own field, the search found it by; null when its own name says it. */
function matchedContact(q: string, c: { name: string; contactName: string | null; contactEmail: string | null; contactPhone: string | null; contacts: { name: string; email: string | null; phone: string | null }[]; attributeValues: { value: string }[] }): string | null {
  if (matchesSearch(q, [c.name])) return null;
  const people = [{ name: c.contactName, email: c.contactEmail, phone: c.contactPhone }, ...c.contacts];
  const found = people.find((p) => matchesSearch(q, [p.name, p.email, p.phone]));
  return found ? found.name || found.email : c.attributeValues.find((v) => matchesSearch(q, [v.value]))?.value ?? null;
}

async function searchRecords(q: string, tenant: TenantWhere, orgId: string, capabilities: readonly VerticalCapability[]): Promise<RecordHit[]> {
  const [requisitions, cohorts, projects, campaigns] = await Promise.all([
    capabilities.includes('placements')
      ? prisma.requisition.findMany({
          // `Requisition.orgId` is required: the default org's `orgId IS NULL` branch is refused by Prisma.
          where: { AND: [searchWhere<Prisma.RequisitionWhereInput>(q, (text) => [{ title: text }]), { orgId }] },
          select: { id: true, title: true },
          orderBy: { createdAt: 'desc' },
          take: RECORD_LIMIT * POOL,
        })
      : [],
    capabilities.includes('mentorship')
      ? prisma.cohort.findMany({
          where: withinTenant(searchWhere<Prisma.CohortWhereInput>(q, (text) => [{ name: text }]), tenant),
          select: { id: true, name: true, archivedAt: true },
          orderBy: { createdAt: 'desc' },
          take: RECORD_LIMIT * POOL,
        })
      : [],
    capabilities.includes('projects')
      ? prisma.project.findMany({
          where: withinTenant(searchWhere<Prisma.ProjectWhereInput>(q, (text) => [{ name: text }]), tenant),
          select: { id: true, name: true },
          orderBy: { createdAt: 'desc' },
          take: RECORD_LIMIT * POOL,
        })
      : [],
    capabilities.includes('companies')
      ? prisma.postCampaign.findMany({
          where: withinTenant(searchWhere<Prisma.PostCampaignWhereInput>(q, (text) => [{ name: text }]), tenant),
          select: { id: true, name: true },
          orderBy: { createdAt: 'desc' },
          take: RECORD_LIMIT * POOL,
        })
      : [],
  ]);
  return [
    ...ranked(q, requisitions, (r) => r.title, RECORD_LIMIT).map((r) => ({ id: r.id, name: r.title, kind: 'requisition' as const, href: `/admin/requisitions/${r.id}` })),
    // A cohort and a project have no page of their own; their list opens on them.
    ...ranked(q, cohorts, (c) => c.name, RECORD_LIMIT).map((c) => ({ id: c.id, name: c.name, kind: 'cohort' as const, href: `/admin/cohorts?search=${encodeURIComponent(c.name)}${c.archivedAt ? '&show=archived' : ''}` })),
    ...ranked(q, projects, (p) => p.name, RECORD_LIMIT).map((p) => ({ id: p.id, name: p.name, kind: 'project' as const, href: `/admin/projects?search=${encodeURIComponent(p.name)}` })),
    ...ranked(q, campaigns, (c) => c.name, RECORD_LIMIT).map((c) => ({ id: c.id, name: c.name, kind: 'campaign' as const, href: `/admin/acquisition/${c.id}` })),
  ];
}

/**
 * The sales rep's search: the records their board and lead page open, by lead or
 * account name — the whole team's where the team read is on, their own book
 * otherwise. A colleague's contact details are not theirs to read
 * (salesTeamDetailAllowed), so e-mail and phone match only inside the rep's own
 * book: a hit on an address would confirm it. No address is returned at all.
 */
async function searchSalesBook(session: Session, q: string) {
  const [tenant, own, teamRead] = await Promise.all([tenantWhere(session), salesBookScope(session), salesTeamReadAllowed(session)]);
  const readable: Prisma.MentorshipRelationWhereInput = teamRead ? {} : own;
  const [relations, companies] = await Promise.all([
    prisma.mentorshipRelation.findMany({
      where: withinTenant(
        {
          AND: [
            readable,
            searchWhere<Prisma.MentorshipRelationWhereInput>(q, (text) => [
              { mentee: { fullName: text } },
              { company: { name: text } },
              { AND: [own, { OR: [{ mentee: { email: text } }, { mentee: { phone: text } }, ...leadContactWhere('email', text)] }] },
            ]),
          ],
        },
        tenant,
      ),
      // Open records first ('ACTIVE' sorts before every closed state), then the newest.
      orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
      // A lead handed on has one record per owner; keep the first (open) one below.
      take: USER_LIMIT * POOL * 2,
      select: {
        id: true,
        mentee: { select: { id: true, fullName: true, role: true } },
        company: { select: { name: true } },
      },
    }),
    prisma.company.findMany({
      where: withinTenant<Prisma.CompanyWhereInput>(
        { AND: [searchWhere<Prisma.CompanyWhereInput>(q, (text) => [{ name: text }]), { mentorships: { some: withinTenant(readable, tenant) } }] },
        tenant,
      ),
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: COMPANY_LIMIT * POOL,
    }),
  ]);
  const byLead = new Map<string, UserHit>();
  for (const r of relations) {
    if (byLead.has(r.mentee.id)) continue;
    byLead.set(r.mentee.id, {
      id: r.mentee.id,
      fullName: r.mentee.fullName,
      email: '',
      role: r.mentee.role,
      relationId: r.id,
      company: r.company?.name ?? null,
      href: salesLeadHref(r.id),
    });
  }
  // The best title first — the lead's name or its account's; equal ones keep "open first, then newest".
  const rank = (u: UserHit) => Math.min(searchRank(q, u.fullName), u.company ? searchRank(q, u.company) : 4);
  const users = [...byLead.values()].sort((a, b) => rank(a) - rank(b)).slice(0, USER_LIMIT);
  return { users, companies: ranked(q, companies, (c) => c.name, COMPANY_LIMIT).map((c) => ({ ...c, href: `/sales/accounts/${c.id}` })) };
}
