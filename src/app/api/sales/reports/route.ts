import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { loadSalesReport } from '@/lib/salesOutcomes';
import { toCsv } from '@/lib/reports/render';
import { getServerDictionary } from '@/i18n/server';

// GET /api/sales/reports?period=&owner=&result=&reason= — the sales report's
// list of won and lost records as CSV: the same rows, under the same rules, as
// the page (src/lib/salesOutcomes.ts). Names and outcomes only, no contact data.
export async function GET(request: Request) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await salesPoolGate(session);
    if (!g.ok) return g.response;
    return withTenantScope(session, async () => {
      const { t, locale } = await getServerDictionary();
      const r = t.sales.reports;
      const report = await loadSalesReport(session, Object.fromEntries(new URL(request.url).searchParams), locale);
      const reasons: Record<string, string> = t.dropoff.reasons;
      const csv = toCsv({
        name: r.title,
        columns: [r.columns.record, r.columns.company, r.columns.owner, r.columns.result, r.columns.reason, r.columns.date, r.columns.days],
        rows: report.rows.map((o) => [
          o.name,
          o.company ?? '',
          o.owner,
          o.result === 'won' ? r.won : o.wasCustomer ? r.cancelled : r.lost,
          o.reason ? reasons[o.reason] ?? o.reason : '',
          o.at.toISOString().slice(0, 10),
          o.days ?? '',
        ]),
      }, locale);
      const filename = `sales-report-${report.range.gte.toISOString().slice(0, 10)}.csv`;
      return new NextResponse(csv, {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` },
      });
    });
  });
}
