import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { NextResponse } from 'next/server';
import { dataImportTemplate } from '@/lib/affiliateDataImportTemplate';

// GET — the empty workbook of the unified data import (#4080): one sheet per
// table with its column keys in the first row, and a sheet that explains every
// column in English, German and Turkish. No data, no example rows.
export async function GET(request: Request) {
  const auth = await requirePermission('affiliate.read', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;
  const body = await dataImportTemplate();
  return new NextResponse(new Uint8Array(body), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="affiliate-data-import.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}
