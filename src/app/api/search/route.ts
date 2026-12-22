import { NextResponse } from 'next/server';
import type { Session } from 'next-auth';
import { requireRoleOrPermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { hasSalesSurface, salesLeadHref } from '@/lib/salesSurface';
import { salesBookScope, salesTeamReadAllowed } from '@/lib/salesBook';
import type { Prisma } from '@prisma/client';

const USER_LIMIT = 8;
const COMPANY_LIMIT = 5;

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

// GET ?q= — global search over users (by name/email) and companies (by name).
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
    if (
      (isMentor || params.get('surface') === 'sales') &&
      hasSalesSurface(session.user.role, await shellCapabilities(session.user.orgId))
    ) {
      return NextResponse.json(await searchSalesBook(session, q));
    }

    const userWhere: Prisma.UserWhereInput = {
      OR: [{ fullName: { contains: q } }, { email: { contains: q } }],
    };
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

    const [users, companies] = await Promise.all([
      prisma.user.findMany({
        where: withinTenant(userWhere, tenant),
        select: {
          id: true, fullName: true, email: true, role: true,
          menteeRelations: isMentor ? { where: { mentorId: session.user.id }, select: { id: true }, take: 1 } : false,
        },
        take: USER_LIMIT,
        orderBy: { fullName: 'asc' },
      }),
      admin
        ? prisma.company.findMany({ where: withinTenant({ name: { contains: q } }, tenant), select: { id: true, name: true }, take: COMPANY_LIMIT })
        : Promise.resolve([]),
    ]);

    const usersOut: UserHit[] = users.map((u) => {
      const relationId = isMentor ? ((u as { menteeRelations?: { id: string }[] }).menteeRelations?.[0]?.id ?? null) : null;
      return {
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        relationId,
        href: relationId ? `/mentor/mentees/${relationId}` : u.role === 'MENTEE' ? `/admin/candidates/${u.id}` : '/admin/users',
      };
    });

    return NextResponse.json({
      users: usersOut,
      companies: companies.map((c) => ({ ...c, href: `/admin/companies/${c.id}` })),
    });
  });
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
            {
              OR: [
                { mentee: { fullName: { contains: q } } },
                { company: { name: { contains: q } } },
                { AND: [own, { OR: [{ mentee: { email: { contains: q } } }, { mentee: { phone: { contains: q } } }, { company: { contactEmail: { contains: q } } }] }] },
              ],
            },
          ],
        },
        tenant,
      ),
      // Open records first ('ACTIVE' sorts before every closed state), then the newest.
      orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
      // A lead handed on has one record per owner; keep the first (open) one below.
      take: USER_LIMIT * 3,
      select: {
        id: true,
        mentee: { select: { id: true, fullName: true, role: true } },
        company: { select: { name: true } },
      },
    }),
    prisma.company.findMany({
      where: withinTenant({ name: { contains: q }, mentorships: { some: withinTenant(readable, tenant) } }, tenant),
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: COMPANY_LIMIT,
    }),
  ]);
  const byLead = new Map<string, UserHit>();
  for (const r of relations) {
    if (byLead.has(r.mentee.id) || byLead.size === USER_LIMIT) continue;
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
  return { users: [...byLead.values()], companies: companies.map((c) => ({ ...c, href: `/sales/accounts/${c.id}` })) };
}
