import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { listErrorGroups, mayReadErrorLedger } from '@/lib/errorLedger';
import { resolveQueueScope } from '@/lib/mailQueueAdmin';
import { withRequestScope } from '@/lib/requestContext';

export const dynamic = 'force-dynamic';

// GET — the open application errors, latest first (src/lib/errorLedger.ts).
//
// WHO. An error is the deployment's, across both products and every tenant, so
// only the platform operator reads it: the super admin of the default world. The
// default organization's ADMIN, who may open the operations console, may not.
export async function GET(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('analytics.read', { request });
    if ('error' in gate) return gate.error;
    if (!mayReadErrorLedger(await resolveQueueScope(gate.session))) {
      return NextResponse.json({ error: 'Forbidden', code: 'operations_operator_only' }, { status: 403 });
    }
    return NextResponse.json(await listErrorGroups());
  });
}
