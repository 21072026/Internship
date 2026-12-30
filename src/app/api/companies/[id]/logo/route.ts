import { NextResponse } from 'next/server';
import type { Session } from 'next-auth';
import { prisma } from '@/lib/prisma';
import { requireRoleOrPermission } from '@/lib/authz';
import { requireCompanySeat } from '@/lib/companySeatGate';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { contentMatchesType, CONTENT_MISMATCH_ERROR } from '@/lib/fileType';
import { enforceRateLimit } from '@/lib/rateLimit';

// A company's logo as an uploaded file (#4558). Who may write is the rule of
// PUT /api/companies/[id]: the company's OWNER seat for its own company, or an
// admin with `company.write` in the tenant. Anyone else's id is a 404.

const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/webp']);

type Params = { params: Promise<{ id: string }> };

const notFound = () => NextResponse.json({ error: 'Company not found' }, { status: 404 });

/** The refusal for a caller who may not write this company, or null. */
async function refusal(session: Session, admin: boolean, id: string): Promise<NextResponse | null> {
  if (!admin) {
    if (!session.user.companyId || session.user.companyId !== id) return notFound();
    const seat = await requireCompanySeat(session, 'company.profile.write');
    if (seat) return seat;
  }
  const company = await prisma.company.findFirst({ where: withinTenant({ id }, await tenantWhere(session)), select: { id: true } });
  return company ? null : notFound();
}

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const gate = await requireRoleOrPermission(['COMPANY'], 'company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const limited = enforceRateLimit(request, 'company-logo-upload', { limit: 20, windowMs: 10 * 60 * 1000, subject: session.user.id });
  if (limited) return limited;

  return await withTenantScope(session, async () => {
    const refused = await refusal(session, !!gate.admin, id);
    if (refused) return refused;

    // A declared length past the cap is refused before the body is read.
    const tooLarge = () => NextResponse.json({ error: 'Image too large (max 2 MB)', code: 'file_too_large', maxMb: 2 }, { status: 400 });
    if (Number(request.headers.get('content-length') ?? '0') > MAX_BYTES + 64 * 1024) return tooLarge();
    const file = await request.formData().then((f) => f.get('file'), () => null);
    if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    if (!ALLOWED.has(file.type)) {
      return NextResponse.json({ error: 'Only PNG, JPEG or WebP images are allowed', code: 'file_type' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) return tooLarge();
    const data = Buffer.from(await file.arrayBuffer());
    if (!contentMatchesType(data, file.type)) {
      return NextResponse.json({ error: CONTENT_MISMATCH_ERROR, code: 'file_type' }, { status: 400 });
    }

    const tenant = await tenantWhere(session);
    // A new row per upload: the id is the address, and the address is cached.
    const logoUrl = await prisma.$transaction(async (tx) => {
      await tx.companyLogo.deleteMany({ where: { companyId: id } });
      const logo = await tx.companyLogo.create({ data: { companyId: id, contentType: file.type, size: data.length, data }, select: { id: true } });
      const url = `/api/company-logo/${logo.id}`;
      await tx.company.updateMany({ where: withinTenant({ id }, tenant), data: { logoUrl: url } });
      return url;
    });
    return NextResponse.json({ logoUrl });
  });
}

export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  const gate = await requireRoleOrPermission(['COMPANY'], 'company.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
    const refused = await refusal(session, !!gate.admin, id);
    if (refused) return refused;
    const tenant = await tenantWhere(session);
    await prisma.$transaction([
      prisma.companyLogo.deleteMany({ where: { companyId: id } }),
      prisma.company.updateMany({ where: withinTenant({ id }, tenant), data: { logoUrl: null } }),
    ]);
    return NextResponse.json({ logoUrl: null });
  });
}
