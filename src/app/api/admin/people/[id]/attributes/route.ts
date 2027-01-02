import { NextResponse } from 'next/server';
import { z } from 'zod';
import { logAdminChange } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { MAX_ATTRIBUTES_PER_ORG } from '@/lib/orgAttributesRule';
import { notedPerson } from '@/lib/personNotes';
import { recordAttributes, saveRecordAttributes } from '@/lib/recordAttributes';
import { settingsOrgOf } from '@/lib/settingsOrg';

// The organisation's own attributes (/admin/attributes) on one person.

const bodySchema = z.object({ values: z.record(z.string().max(191), z.string().max(1000)).refine((v) => Object.keys(v).length <= MAX_ATTRIBUTES_PER_ORG) });
type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const gate = await requirePermission('user.read', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;
  const { id } = await params;
  return withTenantScope(session, async () => {
    const person = await notedPerson(session, id, grants);
    if (!person) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ attributes: await recordAttributes(await settingsOrgOf(session), { target: 'USER', id: person.id }) });
  });
}

// PUT { values: { <attribute id>: text } } — only what is sent is touched; '' clears.
export async function PUT(request: Request, { params }: Params) {
  const gate = await requirePermission('user.write', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  return withTenantScope(session, async () => {
    const person = await notedPerson(session, id, grants);
    if (!person) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const orgId = await settingsOrgOf(session);
    const saved = await saveRecordAttributes(orgId, { target: 'USER', id: person.id }, parsed.data.values);
    if (!saved.ok) return NextResponse.json({ error: 'Value not accepted', code: saved.code, attributeId: saved.attributeId }, { status: 400 });
    if (saved.changed.length > 0) await logAdminChange(session, request, 'user.attributes_update', { type: 'User', id: person.id }, saved.changed.join(', '));
    return NextResponse.json({ attributes: await recordAttributes(orgId, { target: 'USER', id: person.id }) });
  });
}
