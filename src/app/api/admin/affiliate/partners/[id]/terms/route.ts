import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { addPartnerTerms, listPartnerTerms, PartnerTermsError } from '@/lib/affiliatePartnerTerms';

// A partner's dated commission terms (#4075, src/lib/affiliatePartnerTerms.ts).
// GET (`affiliate.read`) lists them oldest first, each with whether it may still
// be removed, and the first day a new one may start. POST (`affiliate.write`)
// adds one: { effectiveFrom: "YYYY-MM-DD", kind, counter, percentBps?,
// switchAtCustomer?, windowMonths? } — refused (400 with `issues`) when it would
// start on or before the partner's latest payment. Another organisation's
// partner id answers 404, like an id that does not exist.

async function gate(request: Request, permission: 'affiliate.read' | 'affiliate.write') {
  const auth = await requirePermission(permission, { request });
  if ('error' in auth) return { error: auth.error };
  const orgId = auth.session.user.orgId;
  if (!orgId) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  const refusal = await requireCapability(orgId, 'affiliate');
  if (refusal) return { error: refusal };
  return { orgId, actorId: auth.session.user.id };
}

function answer(e: unknown) {
  if (e instanceof PartnerTermsError) {
    if (e.code === 'partner_not_found' || e.code === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (e.code === 'invalid_input') return NextResponse.json({ code: 'invalid_input', issues: e.issues }, { status: 400 });
    return NextResponse.json({ code: e.code }, { status: 409 });
  }
  throw e;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await gate(request, 'affiliate.read');
  if ('error' in g) return g.error;
  const { id } = await params;
  try {
    return NextResponse.json(await listPartnerTerms(g.orgId, id));
  } catch (e) {
    return answer(e);
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await gate(request, 'affiliate.write');
  if ('error' in g) return g.error;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ code: 'invalid_input', issues: [] }, { status: 400 });
  const { id } = await params;
  try {
    const row = await addPartnerTerms(g.orgId, id, body as Record<string, unknown>, g.actorId);
    return NextResponse.json({ id: row.id }, { status: 201 });
  } catch (e) {
    return answer(e);
  }
}
