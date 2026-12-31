import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { enforceRateLimit } from '@/lib/rateLimit';
import { hostVertical } from '@/lib/hostVertical';
import { worldOfOrg } from '@/lib/userWorld';
import { tenantAdminIds } from '@/lib/tenantAdmins';
import { notifyEvent } from '@/lib/notifications/router';
import { logger } from '@/lib/logger';

const schema = z.object({ token: z.string().min(1).max(200) });

// POST { token }: public. Whoever opens an invitation that ran out asks for a
// new one. Nothing is renewed here: how long a link lives is the inviter's
// decision, so the inviter (or the organization's admins) is told, and resending
// is one click on their invitations page.
//
// The answer is the same for every token and is sent before the token is looked
// up: the page says one thing for unknown, used, withdrawn and expired links,
// and neither the words nor the time taken may tell them apart.
export async function POST(request: Request) {
  const limited = enforceRateLimit(request, 'invite-renewal', { limit: 5, windowMs: 15 * 60 * 1000 });
  if (limited) return limited;

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid token' }, { status: 400 });

  const world = await hostVertical();
  after(async () => {
    try {
      await tellInviter(parsed.data.token, world);
    } catch (error) {
      logger.error('Invitation renewal request failed', { error });
    }
  });
  return NextResponse.json({ ok: true });
}

async function tellInviter(token: string, world: Awaited<ReturnType<typeof hostVertical>>): Promise<void> {
  const invite = await prisma.invitationToken.findUnique({
    where: { token },
    select: { id: true, orgId: true, email: true, label: true, role: true, used: true, revokedAt: true, expiresAt: true, invitedById: true },
  });
  // Used: they have an account. Withdrawn: somebody decided against it.
  if (!invite || invite.used || invite.revokedAt || invite.expiresAt > new Date()) return;
  if ((await worldOfOrg(invite.orgId)) !== world) return;

  // A partner's invitation is resent by the admins only (POST /api/invite/[id]).
  const inviter = invite.invitedById && invite.role !== 'AFFILIATE'
    ? await prisma.user.findFirst({ where: { id: invite.invitedById, orgId: invite.orgId, isActive: true, role: { in: ['ADMIN', 'MENTOR'] } }, select: { id: true } })
    : null;
  await notifyEvent(inviter ? inviter.id : await tenantAdminIds(invite.orgId), 'invitation.renewalAsked', { name: invite.email ?? invite.label ?? '—' }, {
    orgId: invite.orgId,
    // Once per invitation and expiry: a resent one that runs out again may be asked for again.
    dedupeKey: `invitation-renewal:${invite.id}:${invite.expiresAt.toISOString()}`,
  });
}
