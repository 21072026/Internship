import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { adminTierFor } from '@/lib/authzRule';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { withTenantScope } from '@/lib/orgContext';
import { getServerDictionary } from '@/i18n/server';
import { csvTime } from '@/lib/csvCell';
import { toCsv } from '@/lib/reports/render';
import { capRows } from '@/lib/listLimit';

const SCREEN_ROWS = 1000;

export async function GET(request: Request) {
  const gate = await requirePermission('org.settings.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // Org-wide contacts must not be exposed to programme admins or observers.
  if (adminTierFor(session.user.role, session.user.adminLevel) !== 'ORG_ADMIN') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const orgId = resolveOrgId(session) ?? await defaultOrgId();
  return withTenantScope(session, async () => {
    const csvWanted = new URL(request.url).searchParams.get('format') === 'csv';
    const found = await prisma.subscriber.findMany({
      where: { orgId }, orderBy: { createdAt: 'desc' },
      // The screen shows the newest thousand; the file is the whole list.
      ...(csvWanted ? {} : { take: SCREEN_ROWS + 1 }),
      select: { id: true, email: true, role: true, locale: true, createdAt: true,
        consentAt: true, confirmedAt: true, unsubscribedAt: true, utmSource: true, utmCampaign: true },
    });
    if (csvWanted) {
      const { locale, t } = await getServerDictionary();
      const h = t.fileText.subscriber;
      const csv = toCsv({
        name: 'subscribers',
        columns: [t.interest.email, h.role, h.language, h.signedUp, h.consent, h.confirmed, h.withdrawn, h.source, h.campaign],
        rows: found.map((row) => [
          row.email, (t.interest.roles as Record<string, string>)[row.role] ?? row.role, row.locale, csvTime(row.createdAt), csvTime(row.consentAt),
          csvTime(row.confirmedAt), csvTime(row.unsubscribedAt), row.utmSource ?? '', row.utmCampaign ?? '',
        ]),
      }, locale);
      return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="subscribers.csv"', 'Cache-Control': 'no-store' } });
    }
    const { rows: items, hasMore } = capRows(found, SCREEN_ROWS);
    return NextResponse.json({ items, hasMore }, { headers: { 'Cache-Control': 'no-store' } });
  });
}
