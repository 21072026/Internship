import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { requirePermission } from '@/lib/authz';

// Pause, resume or rename one survey campaign (#1887). The trigger itself is
// not editable: changing what a campaign means after it has sent would make
// its send history describe a different campaign — create a new one instead.
// DELETE is for the one that has invited nobody yet; after that, pause it.

const patchSchema = z.strictObject({ active: z.boolean().optional(), name: z.string().trim().min(1).max(120).optional() });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const { id } = await params;
  return withTenantScope(session, async () => {
    const updated = await prisma.surveyCampaign.updateMany({ where: withinTenant({ id }, await tenantWhere(session)), data: parsed.data });
    if (updated.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const campaign = await prisma.surveyCampaign.findUnique({ where: { id } });
    await logAdminChange(session, request, 'survey_campaign.update', { type: 'SurveyCampaign', id }, campaign?.name);
    return NextResponse.json({ campaign });
  });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const { id } = await params;
  return withTenantScope(session, async () => {
    const where = withinTenant({ id }, await tenantWhere(session));
    const campaign = await prisma.surveyCampaign.findFirst({ where, select: { name: true } });
    if (!campaign) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    // In the WHERE: a send run may claim its first person between the read and this.
    const { count } = await prisma.surveyCampaign.deleteMany({ where: { AND: [where, { sends: { none: {} } }] } });
    if (count === 0) return NextResponse.json({ error: 'This campaign has already invited people', code: 'handled_meanwhile' }, { status: 409 });
    await logAdminChange(session, request, 'survey_campaign.delete', { type: 'SurveyCampaign', id }, campaign.name);
    return NextResponse.json({ ok: true });
  });
}
