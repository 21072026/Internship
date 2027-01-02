import { rosterActor } from '@/lib/rosterDeprovisionRule';
import { pageNumber } from '@/lib/listUrlState';
import { WAITING_FOR_REVIEW } from '@/lib/accountOpened';
import { NextResponse } from 'next/server';
import { lookedAfterWhere } from '@/lib/mentorHandover';
import { programPeopleWhere, programRelationWhere } from '@/lib/programScopeRule';
import { requireRoleOrPermission } from '@/lib/authz';
import { parseListSort, userOrderBy } from '@/lib/listSort';
import { prisma } from '@/lib/prisma';
import { INTERVIEWER_WHERE } from '@/lib/interviewerWhere';
import { pairAttentionWhere } from '@/lib/quietNow';
import { FOLLOW_UP_LATE_FILTER, QUIET_FILTER } from '@/lib/unassignedCandidates';
import { resolveOrgId } from '@/lib/orgScope';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant, requiredOrgTenant } from '@/lib/tenantFilter';
import { accountState } from '@/lib/accountState';
import { getMentorAvailability } from '@/lib/mentorAvailability';
import type { Prisma } from '@prisma/client';
import { isTagMode, parseTagIds } from '@/lib/tags';
import { mentorHours } from '@/lib/mentorHours';
import { pickerLimit, pickerRoles } from '@/lib/userPickerQuery';
import { searchWhere } from '@/lib/searchText';
import { withRealEmails } from '@/lib/shownAddresses';
import { logger } from '@/lib/logger';

// Field sets, narrowest first (#855). The admin list used to return every
// column — email, phone, university, department, birth year — for every user in
// the tenant, on every screen that needed so much as a name. `view` lets each
// caller ask for what it renders and nothing more.
const SELECTS = {
  // Owner/member pickers: a name and a role badge.
  picker: { id: true, fullName: true, role: true },
  // The /admin/users list: name, email, role badge, active/verified state.
  // `pendingApproval` and `password` are read only to derive `accountState`
  // (#1194) — `password` is stripped from every response below and never
  // reaches a client.
  directory: {
    id: true,
    fullName: true,
    email: true,
    role: true,
    isActive: true,
    emailVerified: true,
    pendingApproval: true,
    password: true,
    // Break-glass exemption from enforced SSO (#1950). A tenant that has
    // switched password sign-in off needs to be able to SEE who can still use
    // one — an exemption nobody can find is how a temporary back door becomes
    // a permanent one.
    ssoExempt: true,
    // The sales dispatcher (#3656): the directory badges it and offers the toggle.
    salesDispatcher: true,
    // Closed to lead hand-offs (#3979): the directory badges it and offers the toggle.
    acceptsLeadHandoffs: true,
    // Whether the account has a second factor at all (#1543). A boolean, not a
    // secret: the admin directory offers "reset two-factor" only to the rows
    // where there is something to reset, so support does not press it blind.
    twoFactorEnabled: true,
    // On the bench (#1778): the directory badges it and offers "return".
    participantState: true,
    benchedReason: true,
    // Who switched the account off: resolved to a name below, never sent raw.
    deactivatedBy: true,
  },
  // Admin mentor pickers (#942): a name plus what's needed to derive
  // availability. `activeMenteeCount` and `availability` are computed below,
  // not selected — see the mentorAvailability branch in GET.
  mentorAvailability: {
    id: true,
    fullName: true,
    role: true,
    mentorCapacity: true,
    acceptingMentees: true,
  },
  // The overview of mentors' hours (/admin/availability): the rows are summed
  // up by mentorHours() and never sent themselves.
  hours: {
    id: true,
    fullName: true,
    timezone: true,
    availabilitySlots: { select: { startTime: true, endTime: true, date: true } },
    availabilityExceptions: { select: { startDate: true, endDate: true } },
  },
} as const;

// No `view` → the historical full set. Still used by the candidates and mentors
// screens, which render university/skills/capacity columns.
const FULL_SELECT = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  university: true,
  department: true,
  graduationYear: true,
  skills: true,
  mentorCapacity: true,
  acceptingMentees: true,
  phone: true,
  isActive: true,
  emailVerified: true,
  createdAt: true,
  // The labels on this person (#887). Selected rather than counted: the list
  // renders them as chips, and a second round trip per row to fetch them would
  // be worse than the join.
  tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
  // The organisation's own attributes, which the mentor list is narrowed by.
  attributeValues: { select: { value: true, attribute: { select: { key: true } } } },
  // Seats taken, for the capacity badge: live relations only, as getMentorAvailability() counts them.
  _count: { select: { mentorRelations: { where: { status: 'ACTIVE' } } } },
} as const;

const ROLES = ['ADMIN', 'MENTOR', 'MENTEE', 'COMPANY', 'SOURCE', 'AFFILIATE'] as const;

// Replace the raw `password` column with the derived `accountState` (#1194).
// One "Inactive" badge used to cover five unrelated situations; the admin list
// needs to tell "never clicked the verification link" apart from "has no
// mailbox at all". The hash is dropped here so it cannot leak to a client.
type MaybeStateRow = {
  password?: string;
  email?: string;
  isActive?: boolean;
  emailVerified?: boolean;
  pendingApproval?: boolean;
};

function withAccountState<T extends object>(users: T[]) {
  return users.map((user) => {
    const { password, ...rest } = user as T & MaybeStateRow;
    // The `picker` field set has neither, and needs no state badge.
    if (rest.isActive === undefined || rest.email === undefined) return rest;
    return {
      ...rest,
      accountState: accountState({
        isActive: rest.isActive,
        emailVerified: rest.emailVerified ?? true,
        pendingApproval: rest.pendingApproval ?? false,
        email: rest.email,
        password,
      }),
    };
  });
}

// The directory prints the address; the state above was derived from the stored one.
async function shownInDirectory<T extends object>(view: string | null, users: T[], tenant: Awaited<ReturnType<typeof tenantWhere>>): Promise<T[]> {
  if (view !== 'directory') return users;
  const [shown, closed] = await Promise.all([
    withRealEmails(users as (T & { id: string; email: string })[]),
    closedByNames(users as { deactivatedBy?: string | null }[], tenant),
  ]);
  return shown.map((u) => {
    const { deactivatedBy, ...rest } = u as typeof u & { deactivatedBy?: string | null };
    return { ...rest, closedBy: (deactivatedBy && closed.get(deactivatedBy)) || null };
  }) as unknown as T[];
}

/** `User.deactivatedBy` (a colleague's id, or "roster:<feedId>") to the name an admin knows. */
async function closedByNames(users: { deactivatedBy?: string | null }[], tenant: Awaited<ReturnType<typeof tenantWhere>>) {
  const actors = [...new Set(users.map((u) => u.deactivatedBy).filter((v): v is string => !!v))];
  const feedIds = actors.filter((a) => a.startsWith(rosterActor(''))).map((a) => a.slice(rosterActor('').length));
  const people = actors.filter((a) => !a.startsWith(rosterActor('')));
  const [named, feeds] = await Promise.all([
    people.length ? prisma.user.findMany({ where: withinTenant({ id: { in: people } }, tenant), select: { id: true, fullName: true } }) : [],
    feedIds.length ? prisma.rosterFeed.findMany({ where: withinTenant({ id: { in: feedIds } }, requiredOrgTenant(tenant)), select: { id: true, name: true } }) : [],
  ]);
  return new Map([...named.map((p) => [p.id, p.fullName] as const), ...feeds.map((f) => [rosterActor(f.id), f.name] as const)]);
}

/**
 * How many active mentees (leads) each listed person still looks after, by the
 * same rule as `GET /api/candidates?owner=`: a live relation with somebody whose
 * own account is active. Finished relations are history, not work (#4795).
 * `quietMentees` is the part of them nobody was in contact with lately, by the
 * rule of `?status=quiet`; `lateMentees` those whose follow-up day has passed
 * (`?status=follow-up-late`).
 */
async function withActiveMentees<T extends { id: string }>(users: T[], tenant: Awaited<ReturnType<typeof tenantWhere>>, orgId: string | null, grants?: Parameters<typeof programRelationWhere>[0]) {
  const countBy = async (ids: string[], more: Prisma.MentorshipRelationWhereInput[] = []) => {
    if (!ids.length) return new Map<string, number>();
    const counts = await prisma.mentorshipRelation.groupBy({
      by: ['mentorId'],
      where: withinTenant<Prisma.MentorshipRelationWhereInput>({
        AND: [lookedAfterWhere(ids), ...(grants ? [programRelationWhere(grants)] : []), ...more],
      }, tenant),
      _count: { _all: true },
    });
    return new Map(counts.map((c) => [c.mentorId, c._count._all]));
  };
  const active = await countBy(users.map((u) => u.id));
  const waiting = async (filter: string) => {
    const where = active.size ? await pairAttentionWhere(filter, orgId) : null;
    return where ? countBy([...active.keys()], [where]) : new Map<string, number>();
  };
  const [quiet, late] = await Promise.all([waiting(QUIET_FILTER), waiting(FOLLOW_UP_LATE_FILTER)]);
  return users.map((u) => ({ ...u, activeMentees: active.get(u.id) ?? 0, quietMentees: quiet.get(u.id) ?? 0, lateMentees: late.get(u.id) ?? 0 }));
}

export async function GET(request: Request) {
  try {
    // A list (#1577): a PROGRAM_ADMIN with grants passes and reads only the
    // people its grants reach (programPeopleWhere, applied to every view below).
    const gate = await requireRoleOrPermission(['MENTOR'], 'user.read', { request, listing: true });
    if ('error' in gate) return gate.error;
    const { session, grants } = gate;

    // Tenant (#2542). `User` is in TENANT_MODELS, so with MT_ENFORCE_ISOLATION
    // on the middleware scopes these reads too — but the flag is off in every
    // deployment today, and since the MARKETING vertical became a second real
    // tenant this route handed one tenant's admin the other's whole user list.
    // So every `where` below is narrowed by hand (src/lib/tenantFilter.ts), the
    // pattern /api/admin/invitations follows: it reads the same
    // `resolveOrgId(session)` the middleware would inject.
    const tenant = await tenantWhere(session);

    return await withTenantScope(session, async () => {
      // Mentors get a minimal, PII-free directory of active mentors/admins —
      // just enough for the project owner/member picker (#618).
      // `for=interview`: only who can be given a scorecard.
      const interviewers = new URL(request.url).searchParams.get('for') === 'interview' ? INTERVIEWER_WHERE : {};
      if (session.user.role === 'MENTOR') {
        const users = await prisma.user.findMany({
          where: withinTenant<Prisma.UserWhereInput>(
            {
              isActive: true,
              OR: [
                { role: { in: ['MENTOR', 'ADMIN'] } },
                { role: 'MENTEE', menteeRelations: { some: { mentorId: session.user.id } } },
              ],
              AND: [interviewers],
            },
            tenant,
          ),
          select: SELECTS.picker,
          orderBy: { fullName: 'asc' },
        });
        return NextResponse.json({ users });
      }

      const { searchParams } = new URL(request.url);
      const view = searchParams.get('view');
      const select =
        view === 'picker' || view === 'directory' || view === 'mentorAvailability' ? SELECTS[view] : FULL_SELECT;

      const roleParam = searchParams.get('role');
      const role = ROLES.find((r) => r === roleParam);
      const status = searchParams.get('status');
      const search = searchParams.get('search')?.trim();

      const filters: Prisma.UserWhereInput = {};
      if (role) filters.role = role;
      if (status === 'active') filters.isActive = true;
      if (status === 'archived') filters.isActive = false;
      if (status === 'waiting') Object.assign(filters, WAITING_FOR_REVIEW);
      // The bench (#1778) — active accounts parked for this term.
      if (status === 'benched') {
        filters.isActive = true;
        filters.participantState = 'BENCHED';
      }
      // Its own conjunct below: the tag filter owns `filters.AND`.
      const searchFilter = searchWhere<Prisma.UserWhereInput>(search ?? '', (text) => [{ fullName: text }, { email: text }]);

      // `roles` narrows every view, not only `mentorAvailability` (#4603): a staff
      // picker that asked for ADMIN,MENTOR was answered with the leads as well.
      const rolesFilter: Prisma.UserWhereInput = searchParams.has('roles')
        ? { role: { in: pickerRoles(searchParams.get('roles'), null) } }
        : {};

      // Tag filter (#887), evaluated in the DATABASE. The candidate list pages
      // through the server, so filtering client-side would filter one page and
      // call it the answer.
      //
      // OR is one `some`; AND is one `some` PER TAG, because a single
      // `some: { tagId: { in: [...] } }` means "has any of these" no matter how
      // it is worded. Tag ids are not org-checked here on purpose — they can
      // only narrow the result, and a foreign id simply matches nobody.
      const tagIds = parseTagIds(searchParams.get('tags'));
      if (tagIds.length > 0) {
        const modeParam = searchParams.get('tagMode');
        const mode = isTagMode(modeParam) ? modeParam : 'or';
        if (mode === 'and') {
          filters.AND = tagIds.map((tagId) => ({ tags: { some: { tagId } } }));
        } else {
          filters.tags = { some: { tagId: { in: tagIds } } };
        }
      }

      // The request's filters, narrowed to the caller's tenant as a conjunct —
      // an `AND`, so the search's `OR` and the tag filter's `AND` above can
      // neither widen nor replace it.
      const programScope: Prisma.UserWhereInput[] = grants ? [programPeopleWhere(grants) as Prisma.UserWhereInput] : [];
      const where = withinTenant<Prisma.UserWhereInput>({ AND: [filters, searchFilter, rolesFilter, interviewers, ...programScope] }, tenant);

      // Mentor picker with capacity/availability (#942): same `where` filters
      // as everything else here, but the response needs two computed fields no
      // Prisma `select` can produce — activeMenteeCount and the availability
      // derived from it. One groupBy covers every returned mentor's ACTIVE
      // count instead of a query per mentor. Full list, like `picker`/
      // `directory`, unless the caller asks for a bounded page (#1437).
      //
      // Only the picker roles (src/lib/userPickerQuery.ts): a COMPANY or SOURCE
      // account is never a mentor or a mentee, and shipping their names to be
      // discarded in the browser was most of a 228 KB response. `roles` narrows
      // further (the mentor pickers ask for ADMIN,MENTOR — a handful of rows);
      // `limit` turns the call into one searchable page with its `total`, which
      // is how the mentee picker reaches a thousand people without downloading
      // them.
      if (view === 'mentorAvailability') {
        const roles = pickerRoles(searchParams.get('roles'), roleParam);
        const limit = pickerLimit(searchParams.get('limit'));
        const pickerWhere = withinTenant<Prisma.UserWhereInput>({ AND: [filters, searchFilter, { role: { in: roles } }] }, tenant);
        const [users, total] = await Promise.all([
          prisma.user.findMany({
            where: pickerWhere,
            select: SELECTS.mentorAvailability,
            orderBy: { fullName: 'asc' },
            ...(limit ? { take: limit } : {}),
          }),
          limit ? prisma.user.count({ where: pickerWhere }) : Promise.resolve(null),
        ]);
        const counts = users.length
          ? await prisma.mentorshipRelation.groupBy({
              by: ['mentorId'],
              where: { mentorId: { in: users.map((u) => u.id) }, status: 'ACTIVE' },
              _count: { _all: true },
            })
          : [];
        const activeCountByMentorId = new Map(counts.map((c) => [c.mentorId, c._count._all]));
        return NextResponse.json({
          users: users.map((u) => {
            const activeMenteeCount = activeCountByMentorId.get(u.id) ?? 0;
            return {
              ...u,
              activeMenteeCount,
              availability: getMentorAvailability({
                mentorCapacity: u.mentorCapacity,
                activeMenteeCount,
                acceptingMentees: u.acceptingMentees,
              }),
            };
          }),
          ...(total === null ? {} : { total, limit }),
        });
      }

      if (view === 'hours') {
        const mentors = await prisma.user.findMany({
          where: withinTenant<Prisma.UserWhereInput>({ AND: [where, { role: 'MENTOR' }] }, tenant),
          select: SELECTS.hours,
          orderBy: { fullName: 'asc' },
        });
        return NextResponse.json({ users: mentors.map((m) => ({ id: m.id, fullName: m.fullName, ...mentorHours(m) })) });
      }

      // Pagination is opt-in — applied only when `page` is passed, the same
      // contract /api/mentorship uses. The candidates and mentors screens filter
      // the whole set client-side and would break on a silently truncated list.
      const pageParam = searchParams.get('page');
      if (!pageParam) {
        const users = await prisma.user.findMany({ where, select, orderBy: { createdAt: 'desc' } });
        return NextResponse.json({ users: view === 'picker' ? users : await withActiveMentees(await shownInDirectory(view, withAccountState(users), tenant), tenant, resolveOrgId(session), grants) });
      }

      const page = pageNumber(pageParam);
      const perPage = Math.min(100, Math.max(1, parseInt(searchParams.get('perPage') || '25', 10) || 25));

      const [total, archivedCount, waitingCount, users] = await Promise.all([
        prisma.user.count({ where }),
        // For the "Archived (N)" tab: same role/search filter, opposite status.
        prisma.user.count({ where: withinTenant<Prisma.UserWhereInput>({ AND: [{ ...filters, isActive: false }, rolesFilter, ...programScope] }, tenant) }),
        // For the "Waiting (N)" tab, whatever the list is filtered by: somebody nobody lets in is easily missed.
        prisma.user.count({ where: withinTenant<Prisma.UserWhereInput>({ AND: [WAITING_FOR_REVIEW, ...programScope] }, tenant) }),
        prisma.user.findMany({
          where,
          select,
          orderBy: userOrderBy(parseListSort(searchParams.get('sort'))),
          skip: (page - 1) * perPage,
          take: perPage,
        }),
      ]);

      // A search that misses in this view says where it does match, whatever the role.
      const matching = (state: Prisma.UserWhereInput) =>
        prisma.user.count({ where: withinTenant<Prisma.UserWhereInput>({ AND: [state, searchFilter, ...programScope] }, tenant) });
      const elsewhere = view === 'directory' && search && total === 0
        ? await Promise.all([matching({ isActive: true }), matching(WAITING_FOR_REVIEW), matching({ isActive: false })])
            .then(([active, waiting, archived]) => ({ active, waiting, archived: archived > waiting ? archived : 0 }))
        : undefined;

      return NextResponse.json({ users: view === 'picker' ? users : await withActiveMentees(await shownInDirectory(view, withAccountState(users), tenant), tenant, resolveOrgId(session), grants), total, page, perPage, archivedCount, waitingCount, elsewhere });
    });
  } catch (error) {
    logger.error('Get users error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
