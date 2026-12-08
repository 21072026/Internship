import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withApiKey } from '@/lib/apiKey';
import { withRequestScope } from '@/lib/requestContext';
import { requireCapability } from '@/lib/capabilityGate';
import { resolveIntegrationSource } from '@/lib/integrationSources';
import { KEYSET_ORDER, apiOk, keysetWhere, paginate, parseListQuery } from '@/lib/api/v1';
import { referralLink } from '@/lib/affiliateReferralRule';
import { trackedReferralLink } from '@/lib/affiliateClicks';

// GET — the programme's partners for a registered upstream source system to pull
// (#4078): the product side learns which `?ref=` codes exist and who they belong
// to. Machine to machine; contract in docs/integrations/account-events.md
// § Partner list.
//
// The same door and order as the account events (POST …/events):
//   1. withApiKey(request, 'affiliates:read') — the tenant is the key's org;
//   2. the `[source]` slug resolved inside that org, else 404 `unknown_source`;
//   3. a source bound to one key refuses every other key (403 `wrong_source_key`);
//   4. the org's vertical must carry the `affiliate` capability.
// Then the v1 list contract (src/lib/api/v1.ts): `updatedSince`, `limit`,
// `cursor`, keyset over (updatedAt, id) ascending, so a client polls with the
// last `updated_at` it saw. Payout details, accounts and money are never part
// of it. Outside /api/v1 on purpose (frozen); listed in scripts/check-api-key-routes.mjs.
const RESOURCE = 'affiliate-partners';

export async function GET(request: Request, { params }: { params: Promise<{ source: string }> }) {
  return withRequestScope(request, () =>
    withApiKey(request, 'affiliates:read', async (key) => {
      const source = await resolveIntegrationSource(key.orgId, (await params).source);
      if (!source) {
        return NextResponse.json(
          { code: 'unknown_source', error: 'No integration source with this name is registered for your organization.' },
          { status: 404 },
        );
      }
      if (source.apiKeyId && source.apiKeyId !== key.id) {
        return NextResponse.json({ code: 'wrong_source_key', error: 'This integration source accepts requests from a different API key.' }, { status: 403 });
      }
      const gated = await requireCapability(key.orgId, 'affiliate');
      if (gated) return gated;

      const query = parseListQuery(request, RESOURCE);
      if (query instanceof Response) return query;
      const [rows, settings, org] = await Promise.all([
        prisma.affiliatePartner.findMany({
          where: { AND: [{ orgId: key.orgId }, keysetWhere(query)] },
          orderBy: KEYSET_ORDER,
          take: query.limit + 1,
          select: { id: true, code: true, displayName: true, contactEmail: true, status: true, noticeEffectiveAt: true, createdAt: true, updatedAt: true },
        }),
        prisma.affiliateProgramSettings.findUnique({ where: { orgId: key.orgId }, select: { referralUrl: true } }),
        prisma.organization.findUnique({ where: { id: key.orgId }, select: { publicHost: true } }),
      ]);
      const { rows: pageRows, page } = paginate(RESOURCE, rows, query.limit);
      return apiOk(
        pageRows.map((p) => ({
          code: p.code,
          display_name: p.displayName,
          email: p.contactEmail,
          status: p.status,
          ends_at: p.noticeEffectiveAt?.toISOString() ?? null,
          ref_link: referralLink(settings?.referralUrl, p.code),
          tracked_link: trackedReferralLink(org?.publicHost, settings?.referralUrl, p.code),
          created_at: p.createdAt.toISOString(),
          updated_at: p.updatedAt.toISOString(),
        })),
        page,
      );
    }),
  );
}
