import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { CURRENT_LINK_WHERE } from '@/lib/dealChainWhere';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { attributeTextWhere, parseAttributeFilter } from '@/lib/orgAttributesRule';
import { isTagMode, parseTagIds } from '@/lib/tags';
import { WITHOUT_ACCESS_WHERE } from '@/lib/menteeAccount';
import { markOrphanApplicants, orphanApplicantWhere } from '@/lib/orphanApplicant';
import { skillTermsWhere } from '@/lib/skillFilter';
import { resolveOrgId } from '@/lib/orgScope';
import { searchWhere } from '@/lib/searchText';
import type { Prisma } from '@prisma/client';
import { programMenteeWhere, programRelationWhere } from '@/lib/programScopeRule';
import { userOrderBy } from '@/lib/listSort';
import { CLOCK_RUNS_FOR, overdueStageWhere } from '@/lib/stageClock';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { candidateSort, dueOrderBy } from '@/lib/dueOrder';
import { isOverdueFilter, isQuietFilter, isUnassignedFilter, unassignedMenteeWhere } from '@/lib/unassignedCandidates';
import { getLastContacts } from '@/lib/lastContact';
import { pairAttentionWhere } from '@/lib/quietNow';
import { logger } from '@/lib/logger';
import { leadAddressWhere } from '@/lib/leadContact';

export async function GET(request: Request) {
  try {
    // A list (#1577): a PROGRAM_ADMIN with grants passes and gets them back —
    // its rows are narrowed to the candidates of its granted cohorts/companies
    // below. Every other tier gets `grants` undefined and reads its whole org.
    const gate = await requirePermission('user.read', { request, listing: true });
    if ('error' in gate) return gate.error;
    const { session, grants } = gate;

    return await withTenantScope(session, async () => {
    const { searchParams } = new URL(request.url);
    const skills = searchParams.get('skills');
    const graduationYear = searchParams.get('graduationYear');
    const search = searchParams.get('search');
    const pipelineStatus = searchParams.get('status');
    const city = searchParams.get('city');
    const company = searchParams.get('company');
    const project = searchParams.get('project');
    const cohortId = searchParams.get('cohort');
    const sourceId = searchParams.get('source');
    // Deactivated ("archived") candidates are hidden by default and only shown
    // when the archive view is requested (?archived=1).
    const archived = searchParams.get('archived') === '1';
    // Orphan applicants (#1780): accounts the public apply link created and a
    // mentor declined, which show no other sign of life. `?orphan=1` narrows
    // the list to exactly them; without it they are still MARKED, because the
    // point is to be able to tell one from a real candidate at a glance.
    // The rule itself is never restated here — src/lib/orphanApplicant.ts owns
    // it, and this route asks that module both times.
    const orphanOnly = searchParams.get('orphan') === '1';
    // `?noAccess=1`: entered or imported people who cannot sign in yet, the ones
    // the sign-in link is for (src/lib/menteeAccount.ts).
    const noAccessOnly = searchParams.get('noAccess') === '1';
    // "My candidates" (#2438). The owner of a funnel record in this repo is
    // `MentorshipRelation.mentorId` — Company deliberately has no owner column
    // — so `?mine=1` resolves to "has a LIVE relation whose mentor is me".
    // Scoped to ACTIVE on purpose: a pairing I finished (or was moved off) is
    // somebody else's row now, and listing it under "mine" is how a shared
    // queue grows ghosts. It is merged into the same `some` as the stage /
    // company / project filters, so all of them have to hold on ONE relation
    // and none of them resets the others.
    const mine = searchParams.get('mine') === '1';
    // The same question about somebody else: who is still with this mentor. It is
    // how the people of a deactivated account are found and handed over (#4795).
    const ownerId = searchParams.get('owner') || null;
    // Pagination. `all=1` returns everything (used by CSV/Excel export so the
    // download isn't limited to the current page).
    const all = searchParams.get('all') === '1';
    const page = pageNumber(searchParams.get('page'));
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '24', 10) || 24));

    const where: Record<string, unknown> = {
      role: 'MENTEE',
      // Active candidates by default; the archive view flips this to inactive.
      isActive: !archived,
    };
    if (sourceId) where.sourceId = sourceId;
    // One value of one of the organisation's own attributes.
    const attribute = parseAttributeFilter(searchParams.get('attr'));
    if (attribute) where.attributeValues = { some: { value: attribute.value, attribute: { key: attribute.key } } };
    // Tag filter (#887). OR (default) = "any of these labels", AND = "all of
    // them" — expressed as one `some` per tag, since a single `some` with an
    // `in` list can be satisfied by one row.
    const tagIds = parseTagIds(searchParams.get('tags'));
    if (tagIds.length > 0) {
      const rawMode = searchParams.get('tagMode');
      const mode = isTagMode(rawMode) ? rawMode : 'or';
      if (mode === 'and') {
        where.AND = tagIds.map((tagId) => ({ tags: { some: { tagId } } }));
      } else {
        where.tags = { some: { tagId: { in: tagIds } } };
      }
    }

    const relSome: Record<string, unknown> = {};
    if (mine || ownerId) {
      relSome.mentorId = { ...(mine ? { equals: session.user.id } : {}), ...(ownerId ? { in: [ownerId] } : {}) };
      relSome.status = 'ACTIVE';
    }
    // `unassigned` (#1440) is not a stage: it is "no ACTIVE relation", a
    // conjunct of its own below (src/lib/unassignedCandidates.ts).
    const unassignedOnly = isUnassignedFilter(pipelineStatus);
    // `overdue` is the set behind the dashboard's "N overdue": the same where.
    const overdueOnly = isOverdueFilter(pipelineStatus);
    // `follow-up-late` / `no-follow-up`: the planned day has passed, or there is none.
    // `quiet`: nobody was in contact for as long as the mentor reminder waits.
    const quietOnly = isQuietFilter(pipelineStatus);
    const attention = await pairAttentionWhere(pipelineStatus, resolveOrgId(session));
    if (attention) {
      relSome.AND = [attention, ...(grants ? [programRelationWhere(grants)] : [])];
    } else if (overdueOnly) {
      relSome.AND = [
        overdueStageWhere(await resolvePipelineStages(resolveOrgId(session))),
        ...(grants ? [programRelationWhere(grants)] : []),
      ];
    } else if (pipelineStatus && !unassignedOnly) {
      relSome.pipelineStatus = pipelineStatus;
      // The stage the record is at now, not the one it was handed over on.
      relSome.AND = [CURRENT_LINK_WHERE];
    }
    if (company) relSome.company = { name: company };
    if (project) relSome.project = { name: { contains: project } };
    if (cohortId) {
      relSome.cohortId = cohortId;
      // Who is in the cohort now: a handed-over record counts once, as in its own list.
      relSome.AND ??= [CURRENT_LINK_WHERE];
    }
    if (Object.keys(relSome).length) where.menteeRelations = { some: relSome };

    // Skill terms (#1820): every term must match — a canonical skill's label or
    // alias, or a substring of the free text ("docke" → "Docker") — expressed as
    // SQL by `skillTermsWhere`, so the count and the page come from one query.
    const skillList = skills
      ? skills.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    if (graduationYear) {
      const year = parseInt(graduationYear, 10);
      // Past four digits it is no year, and it does not fit the column either.
      if (year > 0 && year <= 9999) {
        where.graduationYear = year;
      }
    }

    const searchFilter = searchWhere<Prisma.UserWhereInput>(search ?? '', (text) => [
      { fullName: text },
      { email: text },
      // A marketing lead's real address is on its account (src/lib/leadEmail.ts).
      ...leadAddressWhere(text),
      { university: text },
      { department: text },
      attributeTextWhere(text),
    ]);

    const select = {
      id: true,
      fullName: true,
      email: true,
      university: true,
      department: true,
      graduationYear: true,
      skills: true,
      cvUrl: true,
      phone: true,
      whatsapp: true,
      city: true,
      createdAt: true,
      isActive: true,
      // The candidate list is where you pick who to write to, so it says which
      // language each of them reads (#1164).
      preferredLanguage: true,
      // The real address of a marketing lead whose row holds a stand-in (src/lib/leadEmail.ts).
      company: { select: { contactEmail: true } },
      source: { select: { id: true, name: true } },
      // Tag chips on the row, so a filtered list shows WHY each person matched.
      attributeValues: { select: { value: true, attribute: { select: { key: true } } } },
      tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
      menteeRelations: {
        // A PROGRAM_ADMIN sees the candidate's relations inside its grants only (#1577).
        where: grants ? { status: 'ACTIVE' as const, ...programRelationWhere(grants) } : { status: 'ACTIVE' as const },
        include: {
          mentor: { select: { id: true, fullName: true } },
          company: { select: { id: true, name: true } },
          contact: { select: { email: true } },
          value: { select: { expectedCloseOn: true } },
          project: { select: { id: true, name: true } },
        },
      },
    };
    // Generic so the spread keeps the row's other columns in the type — the
    // `orphan` flag below is attached to these objects and needs `id`.
    const normalize = <T extends { skills: unknown }>(c: T) => ({ ...c, skills: (c.skills ?? []) as string[] });

    // Composed with AND rather than spread into `where`: the orphan rule already
    // constrains `menteeRelations` and `NOT`, and both of those keys are set
    // above by the stage filter and by nothing respectively — merging by spread
    // would silently drop one of the two rules instead of intersecting them.
    //
    // Tenant (#2542): the caller's own tenant, by hand, as one more conjunct —
    // the middleware injects nothing while MT_ENFORCE_ISOLATION is off, and
    // this is the admin's whole candidate book (src/lib/tenantFilter.ts).
    const tenant = await tenantWhere(session);
    const skillWhere = skillList.length ? await skillTermsWhere(resolveOrgId(session), skillList) : null;
    const programScope = grants ? [programMenteeWhere(grants)] : [];
    const queryFor = (person: Record<string, unknown>) => {
      const base = {
        AND: [
          person,
          searchFilter,
          searchWhere<Prisma.UserWhereInput>(city ?? '', (text) => [{ city: text }]),
          ...(orphanOnly ? [orphanApplicantWhere()] : []),
          ...(noAccessOnly ? [WITHOUT_ACCESS_WHERE] : []),
          ...(unassignedOnly ? [unassignedMenteeWhere()] : []),
          ...(overdueOnly || quietOnly ? [CLOCK_RUNS_FOR] : []),
          ...programScope,
        ],
      };
      return withinTenant(skillWhere ? { AND: [base, skillWhere] } : base, tenant);
    };
    const query = queryFor(where);

    // One branch: every filter, the skill terms included, is SQL (#1820), so the
    // database counts and pages the same set.
    // The other tab under the same filters: a stage bar counts archived people
    // too, and without this number the list behind it just looks short.
    const [total, archivedCount, owner] = await Promise.all([
      prisma.user.count({ where: query }),
      all || archived ? undefined : prisma.user.count({ where: queryFor({ ...where, isActive: false }) }),
      // Named for the filter: a deactivated mentor is in no picker.
      ownerId ? prisma.user.findFirst({ where: withinTenant<Prisma.UserWhereInput>({ id: ownerId, role: { in: ['ADMIN', 'MENTOR'] } }, tenant), select: { id: true, fullName: true } }) : undefined,
    ]);
    // Newest first, except the unassigned queue, which reads longest-waiting
    // first (#1440), and a filter about a day, which reads by that day;
    // `?sort=oldest|newest|name` overrides either.
    const sort = candidateSort(searchParams.get('sort'), pipelineStatus);
    const inDueOrder = async () => {
      // The day is on the relation, and a person may have several: the order comes from there.
      const due = await prisma.mentorshipRelation.findMany({
        where: withinTenant<Prisma.MentorshipRelationWhereInput>({ AND: [relSome], mentee: query }, tenant),
        orderBy: dueOrderBy(pipelineStatus) ?? undefined,
        select: { menteeId: true },
      });
      const everyone = [...new Set(due.map((r) => r.menteeId))];
      const ids = all ? everyone : everyone.slice((page - 1) * pageSize, page * pageSize);
      const rows = await prisma.user.findMany({ where: withinTenant({ id: { in: ids } }, tenant), select });
      const byId = new Map(rows.map((c) => [c.id, c]));
      return ids.flatMap((id) => byId.get(id) ?? []);
    };
    const raw = sort === 'due' ? await inDueOrder() : await prisma.user.findMany({
      where: query,
      select,
      orderBy: userOrderBy(sort),
      ...(all ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
    });
    const candidates = raw.map(normalize);

    // One extra query for the page in hand rather than a per-row check or a
    // second copy of the rule on the client. Skipped for `all=1` (the CSV/Excel
    // export), which is unbounded and does not render a badge — an `IN` list of
    // every candidate in the org is not worth a column nothing reads.
    const orphanIds = all || orphanOnly ? null : await markOrphanApplicants(candidates.map((c) => c.id));
    const lastContacts = await getLastContacts(
      candidates.flatMap((c) => c.menteeRelations.map((r) => ({ id: r.id, menteeId: c.id }))),
    );
    const withOrphan = candidates.map((c) => ({
      ...c,
      menteeRelations: c.menteeRelations.map((r) => ({ ...r, lastContactAt: lastContacts.get(r.id)?.at ?? null })),
      // Under `?orphan=1` every row matched the rule by construction.
      orphan: orphanIds ? orphanIds.has(c.id) : orphanOnly,
    }));

    return NextResponse.json({ candidates: withOrphan, owner, total, archivedCount: archived ? total : archivedCount, page, pageSize });
    });
  } catch (error) {
    logger.error('Get candidates error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
