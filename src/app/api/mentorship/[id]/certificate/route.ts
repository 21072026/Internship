import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { sessionCan, programOfRelation } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { canIssueCertificate } from '@/lib/certificateEligibility';
import { issueCertificate } from '@/lib/certificateIssue';
import { requireCapability } from '@/lib/capabilityGate';

// Enough for a reference letter; certificatePdf.ts sets a long one smaller and goes on to a further page.
const BODY_MAX = 4000;

const genSchema = z.object({
  variant: z.enum(['CERTIFICATE', 'REFERENCE_LETTER']),
  locale: z.enum(['en', 'tr', 'de']),
  body: z.string().trim().min(1).max(BODY_MAX),
  signatureName: z.string().trim().max(120).optional(),
  signatureTitle: z.string().trim().max(120).optional(),
});

// POST — generate an org-branded PDF (certificate or reference letter) for a
// completed internship and store it as the mentee's CERTIFICATE Document
// (#813). Admin, or the relation's mentor, only — the mentee cannot generate
// their own.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // An internship certificate is the mentorship module (P3, MKT-6).
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;
  const { id } = await params;
  // Admin reach from the permission rule, not the role string (#1571).
  const isAdmin = await sessionCan(session, 'relation.write', programOfRelation(id));

  return withTenantScope(session, async () => {
    const relation = await prisma.mentorshipRelation.findUnique({
      where: { id },
      include: {
        mentor: { select: { id: true, fullName: true } },
        mentee: { select: { id: true, fullName: true } },
      },
    });
    // Another tenant's relation answers exactly like a missing one (#2542
    // follow-up): the admin allowance below is this tenant's relations only.
    if (!relation || !(await inCallerTenant(relation.orgId, resolveOrgId(session)))) {
      return NextResponse.json({ error: 'Relation not found' }, { status: 404 });
    }

    const isAuthorized = isAdmin || relation.mentorId === session.user.id;
    if (!isAuthorized) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const json = await request.json().catch(() => null);
    const parsed = genSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { variant, locale, body, signatureName, signatureTitle } = parsed.data;

    const stages = await resolvePipelineStages(session.user.orgId, locale);
    if (!canIssueCertificate(relation, stages)) {
      return NextResponse.json({ error: 'Internship is not completed yet' }, { status: 400 });
    }

    const doc = await issueCertificate({
      relation, variant, locale, body, signatureName, signatureTitle,
      actor: { id: session.user.id, email: session.user.email, orgId: session.user.orgId },
    });

    return NextResponse.json({ document: doc }, { status: 201 });
  });
}
