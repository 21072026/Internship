import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { resolveOrgId } from '@/lib/orgScope';
import { WEBHOOK_SECRET_OVERLAP_MS } from '@/lib/webhookDeliveryRule';

// Rotate one webhook's signing secret and return the new value once.
// The replaced secret keeps signing a second header, X-Signature-Previous, for
// WEBHOOK_SECRET_OVERLAP_MS (#4440). A receiver that reads only X-Signature still
// stops verifying until it is redeployed, so rotation stays a deliberate act of its own — editing a subscription
// (PATCH /api/admin/webhooks) never touches the secret.
export async function POST(request: Request) {
  const gate = await requirePermission('org.integrations.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const id = new URL(request.url).searchParams.get('id') || '';
  const secret = randomBytes(24).toString('hex');
  // Scoped to the caller's tenant (#2357): rotating another tenant's signing
  // secret would silently break their receiver. Same pattern as the sibling
  // PATCH/DELETE in ../route.ts — this route binds no tenant context, so the
  // middleware never scopes it even under MT_ENFORCE_ISOLATION.
  const hook = await prisma.webhook.findFirst({ where: { id, orgId: resolveOrgId(session) }, select: { secret: true } });
  if (!hook) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const previousSecretUntil = new Date(Date.now() + WEBHOOK_SECRET_OVERLAP_MS);
  // Guarded on the secret just read: of two rotations at once one wins, and the
  // other must not hand out a secret that never signs anything.
  const { count } = await prisma.webhook.updateMany({
    where: { id, orgId: resolveOrgId(session), secret: hook.secret },
    data: { secret, previousSecret: hook.secret, previousSecretUntil },
  });
  if (!count) return NextResponse.json({ error: 'The secret was rotated at the same moment', code: 'rotation_conflict' }, { status: 409 });

  await logActivity({
    action: 'webhook.secret_rotated',
    level: 'warning',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'webhook',
    targetId: id,
    request,
  });
  // Return the secret once so the receiver can verify signatures; nothing in
  // the app ever reads it back out again.
  return NextResponse.json({ secret, previousSecretUntil });
}
