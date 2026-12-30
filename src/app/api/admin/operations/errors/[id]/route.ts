import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { mayReadErrorLedger, resolveErrorGroup } from '@/lib/errorLedger';
import { resolveQueueScope } from '@/lib/mailQueueAdmin';
import { withRequestScope } from '@/lib/requestContext';

export const dynamic = 'force-dynamic';

// POST — mark one application error resolved. It opens again by itself when the
// same error is seen later, so this hides nothing that is still happening. Same
// caller as the list next door.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('analytics.read', { request });
    if ('error' in gate) return gate.error;
    if (!mayReadErrorLedger(await resolveQueueScope(gate.session))) {
      return NextResponse.json({ error: 'Forbidden', code: 'operations_operator_only' }, { status: 403 });
    }
    const { id } = await params;
    if (!(await resolveErrorGroup(id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({ ok: true });
  });
}
