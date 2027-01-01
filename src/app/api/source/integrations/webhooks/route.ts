import { TEXT_LIMITS } from '@/lib/textLimits';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/lib/activity';
import { emit } from '@/lib/events/emit';
import { redactedDiff, WEBHOOK_DIFF_SPEC } from '@/lib/events/diff';
import { WEBHOOK_REENABLED } from '@/lib/webhookDeliveryRule';
import { resolveOrgId } from '@/lib/orgScope';
import { assertPublicHttpsUrl, SsrfBlockedError } from '@/lib/ssrfGuard';
import { integrationsLocked } from '@/lib/integrationsGate';
import { ownSource } from '@/lib/sourceIntegrations';
import { SOURCE_WEBHOOK_EVENTS, checkSourceEventCeiling } from '@/lib/sourceWebhookRule';
import { webhookEventAvailable } from '@/lib/webhookEventCapability';
import { shellCapabilities } from '@/lib/shellCapabilities';

// Self-served webhooks for a SOURCE owner (#2006) — the twin of
// /api/company/integrations/webhooks, same shape and same rules.
//
// A hook registered here carries `Webhook.sourceId`: its events never exceed
// SOURCE_WEBHOOK_EVENTS (above → 403 `event_above_ceiling`, never trimmed),
// and fan-out delivers one only when the event's candidate was referred by
// this source (src/lib/sourceWebhookScope.ts) — the check is at delivery, so
// an admin later widening the hook's events still sends it nothing else.
//
// Same guards and audit trail as the admin path: the SSRF guard on the URL,
// the INTEGRATIONS_API plan gate on a new subscription, `webhook.created` /
// `webhook.deleted` at warning level and their events. The signing secret is
// shown once. List and delete only ever match the caller's own source.

/** Subscriptions one source may hold — an unbounded list is an amplifier. */
const MAX_HOOKS_PER_SOURCE = 10;

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const source = await ownSource(session, 'GET /api/source/integrations/webhooks');
  if (source instanceof NextResponse) return source;
  const webhooks = await prisma.webhook.findMany({
    where: { sourceId: source.id, orgId: resolveOrgId(session) },
    orderBy: { createdAt: 'desc' },
    select: { id: true, url: true, events: true, active: true, createdAt: true, lastSuccessAt: true, disabledAt: true, disabledReason: true },
  });
  return NextResponse.json({ webhooks, eventTypes: SOURCE_WEBHOOK_EVENTS });
}

const schema = z.object({
  url: z.url().max(TEXT_LIMITS.webhookUrl),
  events: z.array(z.string()).min(1).max(SOURCE_WEBHOOK_EVENTS.length),
});

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const source = await ownSource(session, 'POST /api/source/integrations/webhooks');
  if (source instanceof NextResponse) return source;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', code: 'validation_failed' }, { status: 400 });
  const ceiling = checkSourceEventCeiling(parsed.data.events);
  if (!ceiling.ok) {
    return NextResponse.json({ error: 'Event not available to a source webhook', code: 'event_above_ceiling', events: ceiling.above }, { status: 403 });
  }
  // The product's events only (MKT-6b), the same refusal as the admin path.
  const capabilities = await shellCapabilities(resolveOrgId(session));
  const unavailable = parsed.data.events.filter((e) => !webhookEventAvailable(e, capabilities));
  if (unavailable.length) {
    return NextResponse.json({ error: 'Event not available in this product', code: 'event_unavailable', events: unavailable }, { status: 400 });
  }
  const locked = await integrationsLocked(session);
  if (locked) return locked;
  const orgId = resolveOrgId(session);
  if ((await prisma.webhook.count({ where: { sourceId: source.id, orgId } })) >= MAX_HOOKS_PER_SOURCE) {
    return NextResponse.json({ error: 'Too many webhooks', code: 'limit_reached', limit: MAX_HOOKS_PER_SOURCE }, { status: 409 });
  }
  // The URL is fetched from the server's network position: the same guard as
  // the admin form, at registration (and again at every delivery).
  try {
    await assertPublicHttpsUrl(parsed.data.url);
  } catch (e) {
    return NextResponse.json({ error: e instanceof SsrfBlockedError ? e.message : 'Invalid webhook URL', code: 'invalid_url' }, { status: 400 });
  }

  const events = [...new Set(parsed.data.events)];
  const secret = randomBytes(24).toString('hex');
  const webhook = await prisma.webhook.create({ data: { url: parsed.data.url, events, secret, orgId, sourceId: source.id, source: 'source' } });
  await logActivity({
    action: 'webhook.created',
    level: 'warning',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'webhook',
    targetId: webhook.id,
    detail: `${webhook.url} source=${source.id} (self-served)`,
    request,
  });
  await emit(
    'webhook.registered',
    { webhookId: webhook.id, events, changes: redactedDiff(null, { url: webhook.url, events: webhook.events, active: webhook.active }, WEBHOOK_DIFF_SPEC) },
    { orgId: webhook.orgId, actor: { id: session.user.id, type: 'user' } },
  );
  return NextResponse.json({ webhook: { id: webhook.id, url: webhook.url, events }, secret }, { status: 201 });
}

// PATCH ?id= — take a hook back into service that was switched off after a
// failure streak (#1695). It clears that state and nothing else: `active` is the
// admin's own pause, and an owner cannot lift it.
export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const source = await ownSource(session, 'PATCH /api/source/integrations/webhooks');
  if (source instanceof NextResponse) return source;
  const body = await request.json().catch(() => null);
  if (body?.enabled !== true) return NextResponse.json({ error: 'Validation failed', code: 'validation_failed' }, { status: 400 });
  const id = new URL(request.url).searchParams.get('id') || '';
  const orgId = resolveOrgId(session);
  const hook = await prisma.webhook.findFirst({ where: { id, sourceId: source.id, orgId }, select: { id: true } });
  if (!hook) return NextResponse.json({ error: 'Not found', code: 'not_found' }, { status: 404 });
  // Switching one back on is setting up an integration, as on the admin path.
  const locked = await integrationsLocked(session);
  if (locked) return locked;
  const { count } = await prisma.webhook.updateMany({
    where: { id, sourceId: source.id, orgId, disabledAt: { not: null } },
    data: WEBHOOK_REENABLED,
  });
  if (count) {
    await logActivity({
      action: 'webhook.updated',
      level: 'warning',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'webhook',
      targetId: id,
      detail: `resumed source=${source.id} (self-served)`,
      request,
    });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const source = await ownSource(session, 'DELETE /api/source/integrations/webhooks');
  if (source instanceof NextResponse) return source;
  const id = new URL(request.url).searchParams.get('id') || '';
  const where = { id, sourceId: source.id, orgId: resolveOrgId(session) };
  const before = await prisma.webhook.findFirst({ where, select: { url: true, events: true, active: true, orgId: true } });
  // Another source's id matches nothing: the same 404 as a missing one.
  if (!before) return NextResponse.json({ error: 'Not found', code: 'not_found' }, { status: 404 });
  await prisma.webhook.deleteMany({ where });
  await emit(
    'webhook.deleted',
    { webhookId: id, changes: redactedDiff({ url: before.url, events: before.events, active: before.active }, null, WEBHOOK_DIFF_SPEC) },
    { orgId: before.orgId, actor: { id: session.user.id, type: 'user' } },
  );
  await logActivity({
    action: 'webhook.deleted',
    level: 'warning',
    actorId: session.user.id,
    actorEmail: session.user.email ?? null,
    targetType: 'webhook',
    targetId: id,
    detail: `source=${source.id} (self-served)`,
    request,
  });
  return NextResponse.json({ ok: true });
}
