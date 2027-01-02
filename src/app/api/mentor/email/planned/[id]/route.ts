import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRoleOrPermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { logActivity } from '@/lib/activity';
import { plannedContent } from '@/lib/plannedEmail';

// DELETE — call a planned e-mail off: its own sender, or an administrator. While
// it is being sent this stops it before the next person.
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'mail.write', { request });
  if ('error' in gate) return gate.error;
  const { session, admin } = gate;
  const { id } = await params;
  return await withTenantScope(session, async () => {
    const where = {
      id,
      orgId: resolveOrgId(session) ?? (await defaultOrgId()),
      ...(admin ? {} : { senderId: session.user.id }),
    };
    const row = await prisma.plannedEmail.findFirst({ where, select: { content: true } });
    const gone = row ? await prisma.plannedEmail.deleteMany({ where }) : { count: 0 };
    if (!row || gone.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await logActivity({
      action: 'mentor_email.plan_cancelled', actorId: session.user.id, actorEmail: session.user.email ?? null,
      targetType: 'plannedEmail', targetId: id, detail: plannedContent(row.content)?.canonical.subject.slice(0, 120) ?? null, request,
    });
    return NextResponse.json({ ok: true });
  });
}
