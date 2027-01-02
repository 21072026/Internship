import { NextResponse } from 'next/server';
import { z } from 'zod';
import { logAdminChange } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { prisma } from '@/lib/prisma';
import { ATTRIBUTE_BATCH_MAX } from '@/lib/orgAttributesRule';
import { setAttributeOnMany } from '@/lib/recordAttributes';
import { withRequestScope } from '@/lib/requestContext';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// PUT { ids, attributeId, value } — one value of one of the organisation's own
// attributes on the ticked people, or with `?target=COMPANY` companies; '' takes
// it off. A record of another tenant is skipped like one that does not exist.

const bodySchema = z.object({
  ids: z.array(z.string().min(1).max(191)).min(1).max(ATTRIBUTE_BATCH_MAX),
  attributeId: z.string().min(1).max(191),
  value: z.string().max(1000),
});

export async function PUT(request: Request) {
  return withRequestScope(request, async () => {
    const target = new URL(request.url).searchParams.get('target') === 'COMPANY' ? 'COMPANY' as const : 'USER' as const;
    const gate = await requirePermission(target === 'USER' ? 'user.write' : 'company.write', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const { attributeId, value } = parsed.data;
    return withTenantScope(session, async () => {
      const where = withinTenant({ id: { in: parsed.data.ids } }, await tenantWhere(session));
      const found = target === 'USER'
        ? await prisma.user.findMany({ where, select: { id: true } })
        : await prisma.company.findMany({ where, select: { id: true } });
      if (found.length === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const saved = await setAttributeOnMany(await settingsOrgOf(session), target, found.map((r) => r.id), attributeId, value);
      if (!saved.ok) return NextResponse.json({ error: 'Value not accepted', code: saved.code }, { status: 400 });
      // One entry per record, so each one's own history says who did it.
      const [action, type] = target === 'USER' ? ['user.attributes_update', 'User'] as const : ['company.attributes_update', 'Company'] as const;
      for (const id of saved.changed) await logAdminChange(session, request, action, { type, id }, saved.key);
      return NextResponse.json({ changed: saved.changed.length });
    });
  });
}
