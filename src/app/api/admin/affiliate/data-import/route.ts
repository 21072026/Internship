import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { runDataImport } from '@/lib/affiliateDataImport';

// POST multipart — the unified affiliate data import (#4080,
// docs/affiliate-module.md § Unified data import). `affiliate.write`, MARKETING
// only, the org from the session. Fields: `file` (the workbook, ≤ 10 MB),
// `cutoff` (YYYY-MM-DD, optional: invoices paid up to that day are history) and
// `dryRun` ("false" for a real run; anything else checks). The answer has the
// same shape either way: issues, a report per sheet, whether anything was written.
// One issue anywhere blocks the whole delivery.
const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const auth = await requirePermission('affiliate.write', { request });
  if ('error' in auth) return auth.error;
  const orgId = auth.session.user.orgId;
  if (!orgId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return refusal;

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!form || !(file instanceof Blob) || file.size === 0) return NextResponse.json({ code: 'invalid_input' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ code: 'too_large' }, { status: 413 });
  const cutoff = typeof form.get('cutoff') === 'string' && (form.get('cutoff') as string).trim() !== '' ? (form.get('cutoff') as string).trim() : null;
  const dryRun = form.get('dryRun') !== 'false';

  const result = await runDataImport({ orgId, actorId: auth.session.user.id, file: Buffer.from(await file.arrayBuffer()), cutoff, dryRun });
  if (!result.ok) return NextResponse.json({ code: result.code }, { status: result.code === 'no_plan' ? 409 : 400 });
  return NextResponse.json({ ...result, issues: result.issues.slice(0, 500), issueCount: result.issues.length });
}
