import { NextResponse } from 'next/server';
import { z } from 'zod';
import { logAdminChange } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { MAX_ATTRIBUTES_PER_ORG } from '@/lib/orgAttributesRule';
import { prisma } from '@/lib/prisma';
import { recordAttributes, saveRecordAttributes } from '@/lib/recordAttributes';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// The organisation's own attributes (/admin/attributes) on one company.

const bodySchema = z.object({ values: z.record(z.string().max(191), z.string().max(1000)).refine((v) => Object.keys(v).length <= MAX_ATTRIBUTES_PER_ORG) });
type Params = { params: Promise<{ id: string }> };

const companyOf = async (session: Parameters<typeof tenantWhere>[0], id: string) =>
  prisma.company.findFirst({ where: withinTenant({ id }, await tenantWhere(session)), select: { id: true } });

export async function GET(request: Request, { params }: Params) {
  const gate = await requirePermission('company.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const { id } = await params;
  return withTenantScope(session, async () => {
    const company = await companyOf(session, id);
    if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    return NextResponse.json({ attributes: await recordAttributes(await settingsOrgOf(session), { target: 'COMPANY', id: company.id }) });
  });
}

// PUT { values: { <attribute id>: text } } — only what is sent is touched; '' clears.
export async function PUT(request: Request, { params }: Params) {
  const gate = await requirePermission('company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  return withTenantScope(session, async () => {
    const company = await companyOf(session, id);
    if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    const orgId = await settingsOrgOf(session);
    const saved = await saveRecordAttributes(orgId, { target: 'COMPANY', id: company.id }, parsed.data.values);
    if (!saved.ok) return NextResponse.json({ error: 'Value not accepted', code: saved.code, attributeId: saved.attributeId }, { status: 400 });
    if (saved.changed.length > 0) await logAdminChange(session, request, 'company.attributes_update', { type: 'Company', id: company.id }, saved.changed.join(', '));
    return NextResponse.json({ attributes: await recordAttributes(orgId, { target: 'COMPANY', id: company.id }) });
  });
}
