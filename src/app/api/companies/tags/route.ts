import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { logAdminChange } from '@/lib/activity';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { COMPANY_BATCH_MAX } from '@/lib/companyBatch';
import { MAX_TAGS_PER_COMPANY } from '@/lib/tags';

// One of the organisation's labels on one company or several, or off them again.
// A company of another tenant is skipped like one that does not exist; one that
// already carries the most labels it may is counted in the answer.

const bodySchema = z.object({
  companyIds: z.array(z.string().min(1).max(191)).min(1).max(COMPANY_BATCH_MAX),
  tagId: z.string().min(1).max(191),
  action: z.enum(['add', 'remove']),
});

export async function PUT(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('company.write', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    const { companyIds, tagId, action } = parsed.data;
    return withTenantScope(session, async () => {
      const tag = await prisma.tag.findFirst({ where: { id: tagId, orgId: await settingsOrgOf(session) }, select: { id: true, name: true } });
      if (!tag) return NextResponse.json({ error: 'Tag not found' }, { status: 404 });
      const companies = await prisma.company.findMany({
        where: withinTenant({ id: { in: companyIds } }, await tenantWhere(session)),
        select: { id: true, name: true, tags: { select: { tagId: true } } },
      });
      if (companies.length === 0) return NextResponse.json({ error: 'Company not found' }, { status: 404 });
      const carries = (c: (typeof companies)[number]) => c.tags.some((x) => x.tagId === tag.id);
      const open = companies.filter((c) => carries(c) === (action === 'remove'));
      const change = action === 'remove' ? open : open.filter((c) => c.tags.length < MAX_TAGS_PER_COMPANY);
      const ids = change.map((c) => c.id);
      if (action === 'remove') await prisma.companyTag.deleteMany({ where: { tagId: tag.id, companyId: { in: ids } } });
      else if (ids.length > 0) await prisma.companyTag.createMany({ data: ids.map((companyId) => ({ companyId, tagId: tag.id, addedById: session.user.id })), skipDuplicates: true });
      // One entry per company, so each one's own history says who did it.
      for (const c of change) await logAdminChange(session, request, action === 'add' ? 'company.tag_add' : 'company.tag_remove', { type: 'Company', id: c.id }, tag.name);
      return NextResponse.json({ changed: change.length, atLimit: open.length - change.length });
    });
  });
}
