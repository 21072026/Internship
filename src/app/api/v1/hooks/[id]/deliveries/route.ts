import { prisma } from '@/lib/prisma';
import { withApiKey } from '@/lib/apiKey';
import { apiError, apiNotFound, apiOk } from '@/lib/api/v1';
import {
  HOOK_DELIVERIES_DEFAULT,
  HOOK_DELIVERIES_MAX,
  hookDeliverySelect,
  serializeHookDelivery,
} from '@/lib/api/v1Hooks';

// GET /api/v1/hooks/{id}/deliveries (#4304) — the last delivery attempts of one
// of the calling key's subscriptions, newest first: what an integrator needs to
// see why nothing arrives without asking an admin for the log. A diagnostic, not
// a resource to sync, so it takes `limit` and has no cursor.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withApiKey(request, 'hooks:write', async (key) => {
    const raw = new URL(request.url).searchParams.get('limit');
    if (raw !== null && (!/^\d+$/.test(raw) || Number(raw) < 1)) {
      return apiError(400, 'validation_failed', 'The request has invalid parameters', undefined, {
        fields: [{ field: 'limit', message: 'must be a positive integer' }],
      });
    }
    const hook = await prisma.webhook.findFirst({ where: { id, apiKeyId: key.id, orgId: key.orgId }, select: { id: true } });
    if (!hook) return apiNotFound();
    const rows = await prisma.webhookDelivery.findMany({
      where: { webhookId: hook.id, orgId: key.orgId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: Math.min(raw === null ? HOOK_DELIVERIES_DEFAULT : Number(raw), HOOK_DELIVERIES_MAX),
      select: hookDeliverySelect,
    });
    return apiOk(rows.map(serializeHookDelivery));
  });
}
