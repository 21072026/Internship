import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { getServerDictionary } from '@/i18n/server';
import { affiliatePartnerGate } from '@/lib/affiliateContract';
import { EXPORT_MAX_ROWS, exportCsv, isExportDataset, type ExportCell } from '@/lib/affiliateExportRule';
import { partnerCommissions, partnerPayouts } from '@/lib/affiliatePartnerView';

// GET — the signed-in partner's own commissions (`?status=`) or payouts as a CSV
// file (docs/affiliate-module.md § The partner portal). Behind the partner gate and
// built from the reads the portal pages use, so a file never shows more than its screen.
export async function GET(request: Request, { params }: { params: Promise<{ dataset: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const gate = await affiliatePartnerGate(session);
  if (!gate.ok) return gate.response;
  const { dataset } = await params;
  if (!isExportDataset(dataset)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { locale, t } = await getServerDictionary();
  const L = t.affiliatePortal;
  const day = (iso: string | null) => iso?.slice(0, 10) ?? null;
  let header: string[];
  let rows: ExportCell[][];
  let total: number;
  if (dataset === 'commissions') {
    const status = new URL(request.url).searchParams.get('status');
    const data = await partnerCommissions(gate.partner, { status, perPage: EXPORT_MAX_ROWS });
    header = [L.colPaymentDate, L.csvServiceMonth, L.colCustomer, L.csvCustomerName, L.colKind, L.colPayment, L.colCommission, L.csvCurrency, L.colDue, L.colStatus, L.colPaidOn];
    rows = data.rows.map((r) => [
      day(r.accruedAt), r.servicePeriod, r.customerRef, r.customerLabel, L[`kind${r.kind}`],
      { minor: r.paymentAmountMinor }, { minor: r.amountMinor }, r.currency,
      day(r.dueAt), L[`status${r.status}`], day(r.paidAt),
    ]);
    total = data.total;
  } else {
    const data = await partnerPayouts(gate.partner, 1, EXPORT_MAX_ROWS);
    header = [L.colPaidOn, L.colCommission, L.csvCurrency, L.colCount, L.colReference, L.colDeducted];
    rows = data.rows.map((r) => [day(r.paidAt), { minor: r.amountMinor }, r.currency, r.commissions, r.reference, r.deductedMinor > 0 ? { minor: r.deductedMinor } : null]);
    total = data.total;
  }

  return new NextResponse(exportCsv(header, rows, locale), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${dataset}-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'private, no-store',
      ...(total > rows.length ? { 'X-Export-Truncated': String(total) } : {}),
    },
  });
}
