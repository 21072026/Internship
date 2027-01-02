import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { newsletterReach } from '@/lib/newsletterDispatch';
import { resolveOrgId } from '@/lib/orgScope';

const audienceSchema = z.enum(['MENTEE', 'MENTOR', 'BOTH']);

// GET ?audience= — how many people of the caller's own organization an issue
// would go to right now, by the dispatcher's own reading of the audience.
export async function GET(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;

  const audience = audienceSchema.safeParse(new URL(request.url).searchParams.get('audience'));
  if (!audience.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  return NextResponse.json(await newsletterReach(resolveOrgId(session) ?? null, audience.data));
}
