import { NextResponse } from 'next/server';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { undoMarketingAccounts } from '@/lib/marketingImportUndo';
import { withTenantScope } from '@/lib/orgContext';
import { withRequestScope } from '@/lib/requestContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { verticalFor } from '@/lib/verticalContext';

// The screen sends the import in parts: one account takes a few dozen statements.
const bodySchema = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(25) });

/**
 * POST — takes back the companies a marketing import has just added, with the
 * leads it created for them. Which ones may go is `undoMarketingAccounts()`;
 * every other one is counted as `kept`.
 */
export async function POST(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('user.erase', { request });
    if ('error' in gate) return gate.error;
    const { session } = gate;
    if (session.user.impersonatorId) {
      return NextResponse.json({ error: 'Cannot erase accounts while impersonating', code: 'impersonating' }, { status: 400 });
    }
    const orgId = session.user.orgId ?? null;
    const denied = await requireCapability(orgId, 'companies');
    if (denied) return denied;
    if (!orgId || (await verticalFor(orgId)) !== 'MARKETING') {
      return NextResponse.json({ code: 'vertical_mismatch', error: 'The marketing account import is part of the marketing product only.' }, { status: 403 });
    }

    return withTenantScope(session, async () => {
      const parsed = bodySchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
      const ids = [...new Set(parsed.data.ids)];
      const tenant = await tenantWhere(session);
      const removed = await undoMarketingAccounts(ids, (where) => withinTenant(where, tenant));
      if (removed > 0) {
        await logActivity({
          action: 'marketing.accounts.import_undone',
          level: 'warning',
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          detail: `removed ${removed}`,
          request,
        });
      }
      return NextResponse.json({ removed, kept: ids.length - removed });
    });
  });
}
