import { NextResponse } from 'next/server';
import { callDetailsAllowed } from '@/lib/callDetails';
import { outcomeAllowed } from '@/lib/interactionOutcome';
import type { Prisma } from '@prisma/client';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { actorFromSession, can, dispatcherMay, programOfBody } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { orgScoped, resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';
import { scopeForRole, logScopeDenial, andScope } from '@/lib/authzScope';
import { createInteraction } from '@/lib/interactionWrite';
import { createInteractionSchema, interactionInstant } from '@/lib/interactionSchema';
import { isFutureLog } from '@/lib/futureLogRule';
import { z } from 'zod';
import { logger } from '@/lib/logger';


export async function GET(request: Request) {
  try {
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    return await withTenantScope(session, async () => {
    const { searchParams } = new URL(request.url);
    const relationId = searchParams.get('relationId');

    // Fail-closed scoping (#847): COMPANY and SOURCE used to fall past this
    // chain with an empty `where` and read every mentee's interaction log.
    // A role with no defined scope is now denied outright.
    const relationScope = await scopeForRole(session.user, 'relation');
    if (!relationScope) {
      await logScopeDenial(session.user, 'GET /api/interactions');
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Composed through the shared helper (#2288) rather than assigned key by
    // key. No filter here collides with the scope's keys today — but that was
    // also true of /api/mentorship until a search filter was added, so the
    // scope goes in as a conjunct here too. ADMIN's empty scope is dropped by
    // `andScope`, which keeps the pointless `relation: {}` join out of the
    // query exactly as the old length check did.
    //
    // InteractionLog has no orgId of its own — its tenant is its relation's —
    // so the middleware cannot scope this list, flag on or off (#2542). The
    // caller's org is pinned onto the relation join explicitly; for an ADMIN
    // (whose role scope is empty) that is the only thing keeping another
    // tenant's notes out. An org-less caller gets the scope unchanged.
    const relationWhere = orgScoped<Prisma.MentorshipRelationWhereInput>(relationScope, resolveOrgId(session));
    const where = andScope<Prisma.InteractionLogWhereInput>(
      Object.keys(relationWhere).length > 0 ? { relation: relationWhere } : {},
      relationId ? { relationId } : undefined
    );

    const interactions = await prisma.interactionLog.findMany({
      where,
      include: {
        relation: {
          include: {
            mentor: { select: { id: true, fullName: true } },
            mentee: { select: { id: true, fullName: true } },
          },
        },
      },
      orderBy: { date: 'desc' },
    });

    return NextResponse.json({ interactions });
    });
  } catch (error) {
    logger.error('Get interactions error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Admin reach from the permission rule, not the role string (#1571).
    const actor = await actorFromSession(session);
    const isAdmin = !!actor && (await can(actor, 'relation.write', programOfBody(request), session));

    return await withTenantScope(session, async () => {
    const body = await request.json().catch(() => null);
    const parsed = createInteractionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: z.flattenError(parsed.error) },
        { status: 400 }
      );
    }

    const { relationId, date, subject, notes, type, outcome, callDirection, callMinutes } = parsed.data;
    if (isFutureLog(date)) {
      return NextResponse.json({ error: 'An interaction cannot be dated in the future', code: 'date_in_future' }, { status: 400 });
    }
    // Only a call or a WhatsApp can go unanswered (#3902).
    if (!outcomeAllowed(type, outcome)) {
      return NextResponse.json({ error: 'Only a call or a WhatsApp can be unanswered', code: 'outcome_not_allowed' }, { status: 400 });
    }

    if (!callDetailsAllowed(type, outcome, { callDirection, callMinutes })) {
      return NextResponse.json({ error: 'Only a call has a direction, and only an answered one a length', code: 'call_details_not_allowed' }, { status: 400 });
    }

    const relation = await prisma.mentorshipRelation.findUnique({
      where: { id: relationId },
    });

    // Another tenant's relation answers exactly like a missing one (#2542).
    if (!relation || !(await inCallerTenant(relation.orgId, resolveOrgId(session)))) {
      return NextResponse.json({ error: 'Mentorship relation not found' }, { status: 404 });
    }

    const isAuthorized =
      // …or the org's sales dispatcher on this record (#3656).
      isAdmin || relation.mentorId === session.user.id || dispatcherMay(actor, 'relation.write', relation.orgId);

    if (!isAuthorized) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // The row and its effects (metering, webhook, the mentee's bell) through
    // the one write path the public API shares (#1996).
    const interaction = await createInteraction({
      relation,
      date: interactionInstant(date),
      type,
      outcome,
      callDirection,
      callMinutes,
      notes,
      subject,
      actorId: session.user.id,
    });
    // `stageAdvance` (#3746): set when this log moved a first-stage lead on, so
    // the form can say so and offer an Undo; null otherwise.
    return NextResponse.json({ interaction, stageAdvance: interaction.stageAdvance }, { status: 201 });
    });
  } catch (error) {
    logger.error('Create interaction error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
