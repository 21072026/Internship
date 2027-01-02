import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { locales } from '@/i18n/config';
import { resolvePipelineStages } from '@/lib/pipelineStages';
import { canIssueCertificate } from '@/lib/certificateEligibility';
import { hasCertificate } from '@/lib/certificatesMissing';
import { issueCertificate } from '@/lib/certificateIssue';
import { buildCertificateBody, CERTIFICATES_PER_CALL, formatDuration } from '@/lib/certificateTemplates';
import { logger } from '@/lib/logger';

// POST /api/admin/mentorship/certificates — the completion certificate for
// several pairings at once, each with its own names, dates and mentor. The rule
// and the writer are the single form's (#813). What may not get one is skipped
// and counted with its reason: not completed, already has one, dates that do
// not make a period. A reference letter is never written in bulk: its judgement
// is the author's.

const schema = z.strictObject({
  ids: z.array(z.string().min(1).max(64)).min(1).max(CERTIFICATES_PER_CALL),
  locale: z.enum(locales),
  // Empty: each pairing's own mentor signs.
  signatureName: z.string().trim().max(120).optional(),
  signatureTitle: z.string().trim().max(120).optional(),
});

export async function POST(request: Request) {
  const gate = await requirePermission('relation.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const blocked = await requireCapability(session.user.orgId, 'mentorship');
  if (blocked) return blocked;

  return withTenantScope(session, async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', code: 'invalid' }, { status: 400 });
    const { ids, locale, signatureName, signatureTitle } = parsed.data;
    const asked = new Set(ids);
    const [relations, stages] = await Promise.all([
      prisma.mentorshipRelation.findMany({
        where: withinTenant({ id: { in: [...asked] } }, await tenantWhere(session)),
        select: {
          id: true, orgId: true, menteeId: true, status: true, pipelineStatus: true, lifecycleState: true, startDate: true, completedAt: true,
          mentee: { select: { fullName: true } },
          mentor: { select: { fullName: true } },
          company: { select: { name: true } },
        },
      }),
      resolvePipelineStages(session.user.orgId, locale),
    ]);
    const counts = { issued: 0, already: 0, noDates: 0, skipped: asked.size - relations.length };
    // One after the other: two pairings of one person must not both get one.
    for (const r of relations) {
      const startDate = r.startDate.toISOString();
      const endDate = r.completedAt?.toISOString() ?? '';
      const duration = formatDuration(startDate, endDate, locale);
      if (!canIssueCertificate(r, stages)) counts.skipped += 1;
      else if (await hasCertificate(r)) counts.already += 1;
      else if (!duration) counts.noDates += 1;
      else {
        try {
          await issueCertificate({
            relation: r,
            variant: 'CERTIFICATE',
            locale,
            body: buildCertificateBody(
              { menteeName: r.mentee.fullName, mentorName: r.mentor.fullName, companyName: r.company?.name ?? null, startDate, endDate, duration, skills: [] },
              locale,
            ),
            signatureName,
            signatureTitle,
            actor: { id: session.user.id, email: session.user.email, orgId: session.user.orgId },
          });
          counts.issued += 1;
        } catch (error) {
          logger.error('A certificate of a bulk run failed', { error });
          counts.skipped += 1;
        }
      }
    }
    return NextResponse.json(counts);
  });
}
