import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { callDetailsAllowed } from '@/lib/callDetails';
import { outcomeAllowed } from '@/lib/interactionOutcome';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { sessionCan, programOfRelation } from '@/lib/authz';
import { resolveOrgId } from '@/lib/orgScope';
import { interactionAccess, updateInteraction } from '@/lib/interactionWrite';
import { updateInteractionSchema } from '@/lib/interactionSchema';
import { isFutureLog } from '@/lib/futureLogRule';
import { z } from 'zod';
import { logger } from '@/lib/logger';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { interaction, authorized } = await interactionAccess(
      id,
      session.user.id,
      await sessionCan(session, 'program.read', programOfRelation({ interactions: { some: { id } } })),
      resolveOrgId(session)
    );

    if (!interaction) {
      return NextResponse.json({ error: 'Interaction not found' }, { status: 404 });
    }

    if (!authorized && interaction.relation.menteeId !== session.user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    return NextResponse.json({ interaction });
  } catch (error) {
    logger.error('Get interaction error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** The log when the caller may change it (its mentor or an admin of its tenant), else the answer to give. */
async function writableInteraction(id: string) {
  const session = await getServerSession(authOptions);
  if (!session) return { refusal: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const { interaction, authorized } = await interactionAccess(
    id,
    session.user.id,
    await sessionCan(session, 'relation.write', programOfRelation({ interactions: { some: { id } } })),
    resolveOrgId(session)
  );
  if (!interaction) return { refusal: NextResponse.json({ error: 'Interaction not found' }, { status: 404 }) };
  if (!authorized) return { refusal: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { interaction, session };
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await writableInteraction(id);
    if ('refusal' in access) return access.refusal;
    const { interaction } = access;

    const body = await request.json().catch(() => null);
    const parsed = updateInteractionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: z.flattenError(parsed.error) },
        { status: 400 }
      );
    }

    if (parsed.data.date !== undefined && isFutureLog(parsed.data.date)) {
      return NextResponse.json({ error: 'An interaction cannot be dated in the future', code: 'date_in_future' }, { status: 400 });
    }

    // An attempt is a Call or a WhatsApp (#3902), whichever field the edit changes.
    const nextType = parsed.data.type ?? interaction.type;
    const nextOutcome = parsed.data.outcome ?? interaction.outcome;
    if (!outcomeAllowed(nextType, nextOutcome)) {
      return NextResponse.json({ error: 'Only a call or a WhatsApp can be unanswered', code: 'outcome_not_allowed' }, { status: 400 });
    }

    if (!callDetailsAllowed(nextType, nextOutcome, parsed.data)) {
      return NextResponse.json({ error: 'Only a call has a direction, and only an answered one a length', code: 'call_details_not_allowed' }, { status: 400 });
    }

    // The one edit path, shared with the chat card (#1953).
    const updated = await updateInteraction(id, parsed.data);

    return NextResponse.json({ interaction: updated });
  } catch (error) {
    logger.error('Update interaction error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const access = await writableInteraction(id);
    if ('refusal' in access) return access.refusal;

    await prisma.interactionLog.delete({ where: { id } });
    // The kind and the pair, never what the entry said.
    await logAdminChange(access.session, request, 'interaction.delete', { type: 'MentorshipRelation', id: access.interaction.relationId }, access.interaction.type);

    return NextResponse.json({ message: 'Interaction deleted successfully' });
  } catch (error) {
    logger.error('Delete interaction error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
