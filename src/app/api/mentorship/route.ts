import { dateText } from '@/lib/dateInput';
import { parseAttributeFilter } from '@/lib/orgAttributesRule';
import { pageNumber } from '@/lib/listUrlState';
import { NextResponse } from 'next/server';
import { CONTACT_INTERACTION_WHERE } from '@/lib/interactionOutcome';
import { affiliatePartnerNames, affiliatePartnerNameFor } from '@/lib/affiliateLeadSource';
import type { Prisma } from '@prisma/client';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { salesBookScope } from '@/lib/salesBook';
import { actorFromSession, can, requirePermission } from '@/lib/authz';
import { relationOrderBy } from '@/lib/listSort';
import { dueOrderBy, dueSort } from '@/lib/dueOrder';
import { prisma } from '@/lib/prisma';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { z } from 'zod';
import { relationScheduleFields, scheduleCreateData } from '@/lib/relationSchedule';
import { relationScheduleDefaults } from '@/lib/relationScheduleDefaults';
import { isBenched, MENTOR_BENCHED_ERROR } from '@/lib/participantState';
import { DEFAULT_RELATION_KIND, isRelationKind } from '@/lib/placementKind';
import { checkActiveRelationLimit, planLimitError } from '@/lib/planGate';
import { mentorLoadWarnings } from '@/lib/mentorLoadWarnings';
import { openOrStandingLossWhere } from '@/lib/winBackRule';
import { withTenantScope } from '@/lib/orgContext';
import { scopeForRole, logScopeDenial, andScope } from '@/lib/authzScope';
import { resolveOrgId } from '@/lib/orgScope';
import { relationProgramWhere, resolveProgramFilter } from '@/lib/programFilter';
import { resolveStartStage } from '@/lib/pipelineStages';
import { stageTrialWindow } from '@/lib/trialWindow';
import { daysInStage } from '@/lib/stageClock';
import {
  findActiveMentorship,
  AlreadyMentoredError,
  alreadyMentoredBody,
} from '@/lib/activeMentorship';
import { REAL_STAGE_MOVE } from '@/lib/stageChange';
import { stripNextActionFor } from '@/lib/nextActionRule';
import { refuseForeignTargets } from '@/lib/relationTargets';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { agreementStatusesFor, agreementStatusWhere, getActiveAgreement } from '@/lib/mentoringAgreement';
import { isAgreementStatus } from '@/lib/mentoringAgreementRule';
import { announceNewRelation, createGuardedRelation } from '@/lib/relationCreate';
import { MATCH_DECISION_NOTE_MAX } from '@/lib/matching/decisionRule';
import { getLocale } from '@/i18n/server';
import { isEligible } from '@/lib/eligibility';
import { CURRENT_LINK_WHERE } from '@/lib/dealChainWhere';
import { boardPageParams, listIsPaged, recipientPageParams } from '@/lib/boardPage';
import { searchWhere } from '@/lib/searchText';
import { getLastContacts } from '@/lib/lastContact';
import { openEvaluationWhere, pairAttentionWhere } from '@/lib/quietNow';
import { EVALUATION_DUE_FILTER } from '@/lib/evaluationDueRule';
import { logger } from '@/lib/logger';

const createRelationSchema = z.object({
  mentorId: z.string().min(1),
  menteeId: z.string().min(1),
  companyId: z.string().optional(),
  projectId: z.string().optional(),
  // The programme (the Cohort row) the pairing joins (#1626). Checked against
  // the caller's tenant and, for a PROGRAM_ADMIN, its grants; never defaulted.
  cohortId: z.string().min(1).max(64).optional(),
  startDate: dateText.optional(),
  // PLACEMENT (default) | COACHING (#1503); whitelisted below, never z.enum.
  kind: z.string().max(16).optional(),
  // The audit record (#1789): the suggestion batch the admin was shown and
  // their note on why this mentor — stored on the decision row only.
  suggestionBatchId: z.string().min(1).max(64).optional(),
  decisionNote: z.string().max(MATCH_DECISION_NOTE_MAX).optional(),
  // What the pair agrees to (#1784): an end day or a duration, and a meeting
  // interval. Optional; the programme → org defaults fill what is left out.
  ...relationScheduleFields,
});

export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (session.user.role === 'COMPANY' && !session.user.companyId) {
      return NextResponse.json({ error: 'Company assignment is required', code: 'company_not_assigned' }, { status: 403 });
    }
    const companyOrgId = session.user.role === 'COMPANY' ? resolveOrgId(session) : null;
    if (session.user.role === 'COMPANY' && !companyOrgId) {
      return NextResponse.json({ error: 'Organization is required', code: 'organization_required' }, { status: 403 });
    }
    // Does this caller read as an admin (the org-wide agreement column, the
    // re-engagement flag)? The permission rule answers, not the role string (#1571).
    const actor = await actorFromSession(session);
    const isAdmin = !!actor && (await can(actor, 'program.read', undefined, session));

    // Bind the request's tenant so every query below is auto-scoped once
    // MT_ENFORCE_ISOLATION is on (no-op while it's off). See orgContext.ts (#543).
    return await withTenantScope(session, async () => {
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get('status');
    const status = statusParam === 'ACTIVE' || statusParam === 'COMPLETED' ? statusParam : null;
    if (statusParam && !status) {
      // Refused, not ignored: a typo must not answer with a wider list.
      return NextResponse.json({ error: 'Unknown status' }, { status: 400 });
    }
    // The lifecycle filter (#1774): PAUSED, a real COMPLETED, or ENDED — every
    // other ending (early, re-matched, reassigned, won back). Separate from
    // `status`, whose ACTIVE/COMPLETED meaning many callers rely on.
    const lifecycle = searchParams.get('lifecycle');
    const lifecycleWhere: Prisma.MentorshipRelationWhereInput | undefined =
      lifecycle === 'PAUSED'
        ? { status: 'ACTIVE', lifecycleState: 'PAUSED' }
        : lifecycle === 'COMPLETED'
          ? { status: 'COMPLETED', OR: [{ lifecycleState: 'COMPLETED' }, { lifecycleState: null }] }
          : lifecycle === 'ENDED'
            ? { status: 'COMPLETED', lifecycleState: { notIn: ['COMPLETED', 'ACTIVE', 'PAUSED'] } }
            : undefined;
    const search = searchParams.get('search');
    // The programme filter (#1626) — the analytics screens' own rule (#1652):
    // another org's (or a malformed) id is a 404 before anything is read, and
    // the fragment is ANDed with the caller's scope below, so it only ever
    // narrows: a programme outside a PROGRAM_ADMIN's grants lists nothing. The
    // "unassigned" bucket is an org admin's view and lists nothing for a
    // PROGRAM_ADMIN, whose company-only grants could otherwise reach it.
    const programParam = searchParams.get('program');
    let programWhere: Prisma.MentorshipRelationWhereInput | undefined;
    if (programParam) {
      const resolved = await resolveProgramFilter(programParam, await tenantWhere(session));
      if ('error' in resolved) return resolved.error;
      programWhere =
        resolved.filter.kind === 'unassigned' && actor?.adminLevel === 'PROGRAM_ADMIN'
          ? { id: { in: [] } }
          : relationProgramWhere(resolved.filter);
    }
    // The mentoring agreement column and filter (#1792) — ADMIN only, and only
    // in a vertical with pairs. A report, never a gate on the relation.
    const agreementParam = searchParams.get('agreement');
    const showsAgreement = isAdmin && (await shellCapabilities(session.user.orgId)).includes('mentorship');
    const activeAgreement = showsAgreement ? await getActiveAgreement(resolveOrgId(session)) : null;
    // `?attention=` — the pairs waiting for somebody (src/lib/quietNow.ts). An
    // admin's question: whom the owner has not followed up is not shown to the pair.
    const attentionParam = isAdmin ? searchParams.get('attention') : null;
    const attention = attentionParam ? await pairAttentionWhere(attentionParam, resolveOrgId(session)) : null;
    if (attentionParam && !attention) {
      return NextResponse.json({ error: 'Unknown attention filter' }, { status: 400 });
    }
    // `?tag=` and `?attr=<key>:<value>` — the board's view of one label or one of
    // the organisation's own attributes. Both are an administrator's notes about
    // the person, so nobody else can ask by them.
    const tagId = isAdmin ? searchParams.get('tag') : null;
    const attribute = isAdmin ? parseAttributeFilter(searchParams.get('attr')) : null;
    // Pagination is opt-in, so the callers that expect the full list
    // (mentee/mentor dashboards, meeting/email composers) keep working. It used
    // to switch on `page` alone, which made `?pageSize=20` silently return the
    // whole list (#1438); either parameter pages now (src/lib/boardPage.ts).
    const paged = listIsPaged(searchParams);
    // `?owners=id,id` — the board's rep filter (#3658). Ids only, bounded.
    const ownerIds = (searchParams.get('owners') ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter((v) => /^[A-Za-z0-9_-]{1,64}$/.test(v))
      .slice(0, 50);
    // `?surface=sales` — the sales board (#3657 follow-up, src/lib/salesBookRule.ts):
    // only the viewer's own sales book (the whole tenant's for the dispatcher),
    // so every card it lists opens on /sales/leads/<id>. ANDed below like the
    // other filters: it narrows, it never widens. Any other value is ignored.
    const salesBook = searchParams.get('surface') === 'sales' ? await salesBookScope(session) : undefined;
    const pageParam = searchParams.get('page');
    const page = pageNumber(pageParam);
    const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '20', 10) || 20));

    // A COMPANY login in a vertical without `placements` (MARKETING, #2348
    // MKT-2) sees NO relation: there the relations are the tenant's sales
    // funnel — lead name, owner, stage — and the company is the customer, not a
    // hiring partner. An empty list, not a 403: shared components a COMPANY
    // session can still mount (MeetingsManager, the e-mail composers) call this
    // route, and a refusal would break them where an empty list just renders
    // nothing. The whole branch answers empty — never a half-filtered list.
    if (session.user.role === 'COMPANY' && !(await shellCapabilities(session.user.orgId)).includes('placements')) {
      return NextResponse.json(paged ? { relations: [], total: 0, page, pageSize } : { relations: [] });
    }

    // Fail-closed scoping (#848): SOURCE was missing from this chain and read
    // every relation in the tenant. Roles without a defined scope are denied.
    // COMPANY stays read-only and limited to its own company's relations.
    const scope = await scopeForRole(session.user, 'relation');
    if (!scope) {
      await logScopeDenial(session.user, 'GET /api/mentorship');
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Composed, never assigned (#2288). This used to spread `scope` into a
    // `Record<string, unknown>` and then set `where.OR = [...search...]`. The
    // MENTOR/MENTEE scopes are themselves an `OR` over both sides of the
    // relation, so `?search=` did not narrow them — it overwrote them, and any
    // signed-in mentor or mentee could read every relation (and every mentee's
    // e-mail) in the database. `andScope` puts the scope in its own `AND`
    // conjunct where no later filter can reach it, and the real Prisma type
    // replaces the `Record<string, unknown>` that let the collision compile.
    const where = andScope<Prisma.MentorshipRelationWhereInput>(
      scope,
      session.user.role === 'COMPANY'
        ? { orgId: companyOrgId, companyId: session.user.companyId }
        : undefined,
      // The sales board keeps the lost column: a loss closes the record (#2847),
      // and its owner still moves it back or wins it back from there.
      salesBook && status === 'ACTIVE' ? openOrStandingLossWhere() : status ? { status } : undefined,
      lifecycleWhere,
      attention ?? undefined,
      tagId ? { mentee: { tags: { some: { tagId } } } } : undefined,
      attribute ? { mentee: { attributeValues: { some: { value: attribute.value, attribute: { key: attribute.key } } } } } : undefined,
      programWhere,
      // One record, one card on a board (#4274): a handed-over pair keeps its
      // stage for good, so the same person stood on the admin's board under both
      // owners, and on the former mentor's as if they still worked together.
      searchParams.get('view') === 'board' || searchParams.get('current') === '1' ? CURRENT_LINK_WHERE : undefined,
      search
        ? searchWhere<Prisma.MentorshipRelationWhereInput>(search, (text) => [
            { mentor: { fullName: text } },
            { mentee: { fullName: text } },
            { company: { name: text } },
          ])
        : undefined,
      activeAgreement && isAgreementStatus(agreementParam) ? agreementStatusWhere(agreementParam, activeAgreement.version, activeAgreement.key) : undefined,
      // The board's rep filter (#3658): only these owners' records. ANDed with
      // the scope like every other filter here, so it can narrow a caller's view
      // but never widen it — a rep naming a colleague still sees only their own.
      ownerIds.length > 0 ? { mentorId: { in: ownerIds } } : undefined,
      salesBook,
    );

    const include = {
      mentor: { select: { id: true, fullName: true, email: true, department: true } },
      mentee: {
        select: {
          id: true,
          fullName: true,
          email: true,
          university: true,
          graduationYear: true,
          skills: true,
          // So the screens that write TO a mentee — the bulk email composer
          // above all — can show which language they read (#1164).
          preferredLanguage: true,
          // Same idea for the clock they read (#1210): the scheduler previews
          // the picked time on every selected mentee's zone before inviting.
          timezone: true,
          // Only to derive `stageClockPaused` below — destructured out before
          // the response, so the pool date itself reaches no client (#1724).
          reEngageAt: true,
          // Only to name the affiliate partner behind the lead (#3647) —
          // destructured out too; the badge's partner name is the one output.
          source: { select: { name: true } },
        },
      },
      company: { select: { id: true, name: true, industry: true } },
      // Contacts only (#3902): an unanswered call is an attempt, counted on its own.
      _count: { select: { interactions: { where: CONTACT_INTERACTION_WHERE } } },
      // The stage clock (#1724). Only the newest move is needed — the shared
      // helper takes the latest `createdAt` and falls back to `startDate` —
      // so this stays one extra row per relation, not the whole audit trail.
      // Only real moves (#2264): a no-op row would be the newest one here and
      // would restart the stage clock at zero. See REAL_STAGE_MOVE.
      statusChanges: { where: REAL_STAGE_MOVE, orderBy: { createdAt: 'desc' as const }, take: 1, select: { createdAt: true } },
    };

    // `stageDeadline` already rides along on every row (the query uses
    // `include`, so all scalars are selected); `daysInStage` is derived here so
    // the board, the mentee list and the aging report cannot drift apart. The
    // audit row itself is dropped again — the clients only need the number, and
    // the caller's own scope is not widened by either field.
    //
    // `stageClockPaused` is the re-engagement pool (#834) reaching the chip: a
    // mentee with an agreed "we'll write in September" date is not a queue
    // anybody is late on, which is why the admin aging report already drops
    // them from its breach list. The pool date is read here and thrown away —
    // only the boolean ships, and only to the two roles that can already list
    // the pool through GET /api/re-engagement, so COMPANY and SOURCE callers
    // see exactly the payload they saw before.
    const seesPool = isAdmin || session.user.role === 'MENTOR';
    const withStageClock = <
      T extends {
        mentorId: string;
        startDate: Date;
        statusChanges: { createdAt: Date }[];
        mentee: { reEngageAt: Date | null; source?: { name: string } | null };
      },
    >(
      rows: T[]
    ) =>
      rows.map(({ statusChanges, mentee, ...rest }) => {
        // `source` is stripped on purpose: read only for the affiliate badge.
        const { reEngageAt, source: _source, ...menteeRest } = mentee;
        return {
          // The owner's next action (#2563) rides along for the owner and ADMIN
          // only — the board card shows it; a MENTEE/COMPANY/SOURCE reader of
          // the same list does not get the owner's note about them.
          ...stripNextActionFor(session.user, rest),
          mentee: menteeRest,
          daysInStage: daysInStage({ startDate: rest.startDate, statusChanges }),
          ...(seesPool ? { stageClockPaused: reEngageAt != null } : {}),
        };
      });

    // The affiliate partner behind a lead (#3647): staff readers only (the
    // board's audience), by (orgId, code) so a code never crosses a tenant.
    // Reads the source from the raw rows, which still carry it.
    const affiliateNamesFor = async (raw: { orgId: string | null; mentee: { source?: { name: string } | null } }[]) =>
      seesPool ? affiliatePartnerNames(raw.map((r) => ({ orgId: r.orgId, sourceName: r.mentee.source?.name }))) : new Map<string, string>();
    const withAffiliate = <T extends { id: string }>(
      rows: T[],
      raw: { id: string; orgId: string | null; mentee: { source?: { name: string } | null } }[],
      names: Map<string, string>,
    ) => {
      if (!seesPool) return rows;
      const byId = new Map(raw.map((r) => [r.id, affiliatePartnerNameFor(names, { orgId: r.orgId, sourceName: r.mentee.source?.name })]));
      return rows.map((r) => ({ ...r, affiliatePartner: byId.get(r.id) ?? null }));
    };

    const withAgreement = async <T extends { id: string; orgId: string | null }>(rows: T[]) => {
      if (!showsAgreement) return rows;
      const statuses = await agreementStatusesFor(rows);
      return rows.map((r) => ({ ...r, agreementStatus: statuses.get(r.id) ?? null }));
    };

    // `?lastContact=1` — when each pair was last in contact, by the one rule
    // (src/lib/lastContact.ts). Asked for, not always sent: three aggregates.
    const withLastContact = async <T extends { id: string; menteeId: string }>(rows: T[]) => {
      if (!seesPool || searchParams.get('lastContact') !== '1') return rows;
      const last = await getLastContacts(rows);
      return rows.map((r) => ({ ...r, lastContactAt: last.get(r.id)?.at ?? null }));
    };

    // The evaluations waiting to be written, for the list's own question only.
    const withOpenEvaluations = async <T extends { id: string }>(rows: T[]) => {
      if (attentionParam !== EVALUATION_DUE_FILTER) return rows;
      const open = await prisma.evaluationDue.findMany({
        where: withinTenant<Prisma.EvaluationDueWhereInput>({ relationId: { in: rows.map((r) => r.id) }, ...openEvaluationWhere() }, await tenantWhere(session)),
        orderBy: { dueAt: 'asc' },
        select: { relationId: true, type: true, dueAt: true },
      });
      return rows.map((r) => ({ ...r, openEvaluations: open.filter((e) => e.relationId === r.id).map(({ type, dueAt }) => ({ type, dueAt })) }));
    };

    // The pipeline board (#1438): each column's TRUE count, plus only that
    // column's first page of cards — or, with `stage`, one further page of one
    // column. Same `where` (scope, search, filters) as every other read here,
    // so a count can never include a card the caller may not see.
    if (searchParams.get('view') === 'board') {
      const board = boardPageParams(searchParams);
      if ('error' in board) return NextResponse.json({ error: 'Invalid stage', code: board.error }, { status: 400 });
      const counts = await prisma.mentorshipRelation.groupBy({ by: ['pipelineStatus'], where, _count: { _all: true } });
      const countByStage = Object.fromEntries(counts.map((c) => [c.pipelineStatus, c._count._all]));
      const stages = board.stage ? [board.stage] : Object.keys(countByStage);
      const pages = await Promise.all(
        stages.map((stage) =>
          prisma.mentorshipRelation.findMany({
            where: andScope<Prisma.MentorshipRelationWhereInput>(where, { pipelineStatus: stage }),
            include,
            orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
            skip: (board.page - 1) * board.perStage,
            take: board.perStage,
          })
        )
      );
      return NextResponse.json({
        relations: await withAgreement(withAffiliate(withStageClock(pages.flat()), pages.flat(), await affiliateNamesFor(pages.flat()))),
        counts: countByStage,
        perStage: board.perStage,
        page: board.page,
      });
    }

    // The e-mail composer's recipient list (#1438): the relation id and the
    // mentee's name and language only — the composer needs no e-mail, no
    // counts, no stage clock. A page for the list on screen, or every match
    // (bounded) for "select all matching". Same `where` as everything else.
    if (searchParams.get('view') === 'recipients') {
      const rp = recipientPageParams(searchParams);
      const rWhere = rp.relationId ? andScope<Prisma.MentorshipRelationWhereInput>(where, { id: rp.relationId }) : where;
      const [total, recipients] = await Promise.all([
        prisma.mentorshipRelation.count({ where: rWhere }),
        prisma.mentorshipRelation.findMany({
          where: rWhere,
          select: { id: true, company: { select: { name: true } }, mentee: { select: { id: true, fullName: true, preferredLanguage: true } } },
          orderBy: [{ startDate: 'desc' }, { id: 'asc' }],
          skip: (rp.page - 1) * rp.take,
          take: rp.take,
        }),
      ]);
      return NextResponse.json({ recipients, total, page: rp.page, pageSize: rp.take });
    }

    // Who can be invited to a meeting: names and clocks, not the whole record.
    if (searchParams.get('view') === 'invitees') {
      const relations = await prisma.mentorshipRelation.findMany({
        where,
        select: { id: true, mentee: { select: { id: true, fullName: true, timezone: true } }, mentor: { select: { id: true, fullName: true } } },
        orderBy: { startDate: 'desc' },
      });
      return NextResponse.json({ relations });
    }

    if (!paged) {
      const relations = await prisma.mentorshipRelation.findMany({ where, include, orderBy: { startDate: 'desc' } });
      return NextResponse.json({ relations: await withOpenEvaluations(await withLastContact(await withAgreement(withAffiliate(withStageClock(relations), relations, await affiliateNamesFor(relations))))) });
    }

    const sort = dueSort(searchParams.get('sort'), attentionParam);
    const [total, relations] = await Promise.all([
      prisma.mentorshipRelation.count({ where }),
      prisma.mentorshipRelation.findMany({
        where,
        include,
        orderBy: sort === 'due' ? dueOrderBy(attentionParam) ?? undefined : relationOrderBy(sort),
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return NextResponse.json({ relations: await withOpenEvaluations(await withLastContact(await withAgreement(withAffiliate(withStageClock(relations), relations, await affiliateNamesFor(relations))))), total, page, pageSize });
    });
  } catch (error) {
    logger.error('Get mentorships error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    // With a programme named, the permission is asked WITH it (#1626): an org
    // admin, or a PROGRAM_ADMIN holding a grant for that programme. Without
    // one the question is exactly what it always was — tier only, which a
    // PROGRAM_ADMIN never passes (a cohort-less pairing is outside every grant).
    const askedCohort = body && typeof body.cohortId === 'string' && body.cohortId ? body.cohortId : null;
    const caller = askedCohort ? await getServerSession(authOptions) : null;
    const gate = await requirePermission('relation.write', {
      request,
      ...(askedCohort
        ? { subject: { orgId: resolveOrgId(caller), cohortId: askedCohort, companyId: typeof body.companyId === 'string' ? body.companyId : null } }
        : {}),
    });
    if ('error' in gate) {
      // A programme outside a PROGRAM_ADMIN's grants reads as missing, never
      // as "exists but not yours" — the same 404 as another org's programme.
      if (askedCohort && gate.error.status === 403) {
        const actor = await actorFromSession(caller);
        if (actor?.adminLevel === 'PROGRAM_ADMIN' && !actor.impersonatorId) {
          return NextResponse.json({ error: 'Programme not found', code: 'program_not_found' }, { status: 404 });
        }
      }
      return gate.error;
    }
    const { session } = gate;

    return await withTenantScope(session, async () => {
    const parsed = createRelationSchema.safeParse(body ?? {});

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: z.flattenError(parsed.error) },
        { status: 400 }
      );
    }

    const { mentorId, menteeId, companyId, projectId, cohortId, startDate, kind: rawKind, suggestionBatchId, decisionNote, expectedEndDate, durationMonths, expectedMeetingIntervalWeeks } = parsed.data;
    if (rawKind !== undefined && !isRelationKind(rawKind)) {
      return NextResponse.json({ error: 'Unknown kind', code: 'invalid_kind' }, { status: 400 });
    }
    const kind = rawKind ?? DEFAULT_RELATION_KIND;
    const start = startDate ? new Date(startDate) : new Date();

    // The company and project must be the admin's own tenant's (#2613, #2618):
    // unchecked, another tenant's id was attached and its name came back in
    // the response, and an unknown one was a foreign-key 500. Both now answer
    // the same 404.
    const foreignTarget = await refuseForeignTargets(session, { companyId, projectId });
    if (foreignTarget) return foreignTarget;
    // The programme must be this tenant's (#1626); another org's id is the
    // same 404 as a missing one and is never written.
    if (cohortId) {
      const program = await prisma.cohort.findFirst({
        where: withinTenant({ id: cohortId }, await tenantWhere(session)),
        select: { id: true },
      });
      if (!program) return NextResponse.json({ error: 'Programme not found', code: 'program_not_found' }, { status: 404 });
    }

    // Both people from the caller's tenant (#3588): the middleware that would
    // narrow these lookups is off in every deployment, so another org's user was
    // paired — and the relation filed in their org. A foreign id is "invalid".
    const tenant = await tenantWhere(session);
    const [mentor, mentee] = await Promise.all([
      prisma.user.findFirst({ where: withinTenant({ id: mentorId }, tenant) }),
      prisma.user.findFirst({ where: withinTenant({ id: menteeId }, tenant) }),
    ]);

    // Either side may be an admin, a mentor or a mentee (#1141): admins mentor,
    // and someone who mentors can still need mentoring themselves. What stays
    // barred is the COMPANY/SOURCE observer roles — they have no personal
    // mentorship — and pairing someone with themselves.
    const PARTICIPANT_ROLES = ['ADMIN', 'MENTOR', 'MENTEE'];

    if (!mentor || !PARTICIPANT_ROLES.includes(mentor.role)) {
      return NextResponse.json({ error: 'Invalid mentor' }, { status: 400 });
    }
    // Nobody reads the messages of a closed account (the group, the round and
    // the transfer refuse it too). An open screen may still list one.
    if (!mentor.isActive) {
      return NextResponse.json({ error: 'Invalid mentor', code: 'invalid_mentor' }, { status: 400 });
    }
    // A benched mentor (#1778) is not assignable: refused here, not hidden.
    if (isBenched(mentor)) return NextResponse.json(MENTOR_BENCHED_ERROR, { status: 409 });

    if (!mentee || !PARTICIPANT_ROLES.includes(mentee.role)) {
      return NextResponse.json({ error: 'Invalid mentee' }, { status: 400 });
    }

    if (mentorId === menteeId) {
      return NextResponse.json({ error: 'A user cannot mentor themselves' }, { status: 400 });
    }

    // Programme eligibility (#1945): in RULES mode only an ALLOW rule admits
    // the mentee. With a programme (#1626) its rules decide on top of the
    // organisation's; without one, the organisation's own rules decide. The refusal names the deciding rule —
    // this route is ADMIN-only, and the admin is the one who can fix it.
    const eligibility = await isEligible({ id: menteeId, orgId: mentee.orgId }, cohortId ?? null);
    if (!eligibility.ok) {
      return NextResponse.json(
        { error: 'This mentee is not eligible for the programme', code: 'not_eligible', side: 'mentee', reason: eligibility.reason, ruleId: eligibility.ruleId ?? null },
        { status: 403 },
      );
    }
    // …and the mentor, by the rules that target mentors (#3423). No such rule
    // = every mentor stands, so an org that never wrote one sees no change.
    const mentorEligibility = await isEligible({ id: mentorId, orgId: mentee.orgId }, cohortId ?? null, 'MENTOR');
    if (!mentorEligibility.ok) {
      return NextResponse.json(
        { error: 'This mentor is not eligible for the programme', code: 'not_eligible', side: 'mentor', reason: mentorEligibility.reason, ruleId: mentorEligibility.ruleId ?? null },
        { status: 403 },
      );
    }

    // Cheap pre-flight for the common case; the real guard is re-run inside the
    // transaction below (#419) — everything between here and the create is an
    // await another request can win. The refusal names the mentor in the way
    // and carries their relation id, so the admin dialog can offer the transfer
    // (#2289) instead of only reporting the block — this route is ADMIN-only,
    // which is what makes returning the name here acceptable.
    const preflightActive = await findActiveMentorship(prisma, menteeId);
    if (preflightActive) {
      return NextResponse.json(await alreadyMentoredBody(prisma, preflightActive.id), { status: 409 });
    }

    // Plan gate (#547): block a new active relation once the tenant is at its
    // plan limit. No-op for the unlimited default org; existing mentees are
    // never affected.
    const gate = await checkActiveRelationLimit(mentee.orgId);
    if (!gate.allowed) {
      return NextResponse.json(planLimitError(gate), { status: 403 });
    }

    // Capacity/availability warning (#942): advisory only, never blocking — the
    // plan gate above is the only thing that can refuse the assignment. Counted
    // *before* this new relation is created, so it reflects the mentor's load
    // going into the assignment, not after it. Single source of truth for the
    // derivation: getMentorAvailability() (#941).
    const warnings = await mentorLoadWarnings(mentorId, mentor);

    // Start on the tenant's own first on-path stage, not the schema default
    // (#1634) — an org with custom stages has no `APPLICATION_100` column to
    // show the new relation in. Falls back to the canonical first stage for an
    // org that never touched the stage editor.
    const pipelineStatus = await resolveStartStage(mentee.orgId);
    // A tenant whose first stage is TRIAL_ACTIVE gets the trial window with
    // the create (#2551); for every other start stage this is `{}`, no query.
    const trialWindow = await stageTrialWindow({ orgId: mentee.orgId, toStage: pipelineStatus, enteredAt: new Date() });
    // The agreed duration and rhythm (#1784): what the admin chose, else the
    // programme's, then the org's defaults (#1626).
    const schedule = scheduleCreateData(
      { expectedEndDate, durationMonths, expectedMeetingIntervalWeeks },
      start,
      await relationScheduleDefaults(mentee.orgId, cohortId ?? null),
    );

    // The guard and the write, adjacent and atomic (#419). The pre-flight above
    // ran before the plan gate, the availability count and resolveStartStage —
    // three awaits during which another admin could have assigned this mentee.
    // A throw here rolls the create back instead of leaving it committed behind
    // a 409. Everything after this (webhook, notifications, e-mail) stays
    // OUTSIDE: it must not run if the transaction rolls back, and must not hold
    // a transaction open across two SMTP sends.
    let relation;
    try {
      relation = await prisma.$transaction((tx) =>
        createGuardedRelation(tx, {
          mentorId,
          menteeId,
          orgId: mentee.orgId,
          pipelineStatus,
          ...trialWindow,
          companyId: companyId || null,
          projectId: projectId || null,
          cohortId: cohortId || null,
          startDate: start,
          ...schedule,
          kind,
          // A placement enters the funnel when it starts; coaching never does (#1503).
          funnelEnteredAt: kind === 'PLACEMENT' ? start : null,
          // "Assigned to you" (#3874): an admin put this record on the owner's book.
          assignedAt: new Date(),
          assignedById: session.user.id,
        }),
      );
    } catch (e) {
      if (e instanceof AlreadyMentoredError) {
        return NextResponse.json(await alreadyMentoredBody(prisma, e.existingRelationId), { status: 409 });
      }
      throw e;
    }

    // Webhook, decision record, both sides' notices and mails — the shared
    // post-commit half (#1796), the same one a published round runs.
    await announceNewRelation({
      relation,
      mentor,
      mentee,
      companyId: companyId || null,
      actor: { id: session.user.id, orgId: session.user.orgId ?? null },
      decision: {
        source: 'ADMIN_DIRECT',
        suggestionBatchId: suggestionBatchId ?? null,
        note: decisionNote ?? null,
        locale: await getLocale(),
      },
    });

    return NextResponse.json({ relation, warnings }, { status: 201 });
    });
  } catch (error) {
    logger.error('Create mentorship error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
