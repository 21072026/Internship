import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { withTenantScope } from '@/lib/orgContext';
import { scheduledAnnouncementsNaming } from '@/lib/scheduledAudience';
import { rulesNaming } from '@/lib/ruleReferences';

// Which rules and scheduled announcements name this tag. Same gate as the DELETE it precedes; how many
// people carry it is already on the list (#4842).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  return await withTenantScope(gate.session, async () => {
    const { id } = await params;
    const orgId = await settingsOrgOf(gate.session);
    const tag = await prisma.tag.findFirst({ where: { id, orgId }, select: { name: true } });
    if (!tag) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const [rules, announcements] = await Promise.all([rulesNaming(orgId, { kind: 'tag', id }), scheduledAnnouncementsNaming(orgId, 'tagIds', id)]);
    return NextResponse.json({ impact: { name: tag.name, cascade: {}, detach: { ...rules, ...announcements } } });
  });
}
