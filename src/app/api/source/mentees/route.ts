import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createUser } from '@/lib/userCreate';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { logActivity } from '@/lib/activity';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { findPossibleDuplicates } from '@/lib/duplicateDetection';
import { notify } from '@/lib/notify';
import { tenantAdminIds } from '@/lib/tenantAdmins';
import { capSkills } from '@/lib/skills';
import { syncUserSkills } from '@/lib/skillsResolve';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { requireCapability } from '@/lib/capabilityGate';
import { pickMenteeRelation } from '@/lib/menteeRelation';
import { ownSourceId } from '@/lib/ownSource';
import { logger } from '@/lib/logger';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';

// GET — mentees this source has submitted, with their current assignment (if any).
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== 'SOURCE') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = await requireCapability(resolveOrgId(session), 'sourcing');
  if (denied) return denied;
  return await withTenantScope(session, async () => {
    const sourceId = await ownSourceId(session.user.id);
    if (!sourceId) return NextResponse.json({ error: 'No source' }, { status: 403 });

    const mentees = await prisma.user.findMany({
      where: { role: 'MENTEE', sourceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, fullName: true, email: true, university: true, department: true, skills: true, createdAt: true,
        menteeRelations: {
          select: { status: true, startDate: true, completedAt: true, pipelineStatus: true, mentor: { select: { fullName: true } } },
        },
      },
    });
    return NextResponse.json({
      mentees: mentees.map((m) => {
        const { relation, isArchived } = pickMenteeRelation(m.menteeRelations);
        return {
          id: m.id, fullName: m.fullName, email: m.email, university: m.university, department: m.department,
          skills: Array.isArray(m.skills) ? m.skills : [],
          assigned: !!relation && !isArchived,
          // A mentorship that is over is not one that never started.
          ended: isArchived,
          mentor: relation?.mentor.fullName ?? null,
          pipelineStatus: relation?.pipelineStatus ?? null,
          createdAt: m.createdAt,
        };
      }),
    });
  });
}

const schema = z.object({
  fullName: z.string().trim().min(1).max(160),
  email: z.email(),
  university: z.string().trim().max(160).optional(),
  department: z.string().trim().max(160).optional(),
  // A list from the current form, a comma-joined string from an older bundle.
  skills: z.union([z.string().max(2000), z.array(z.string().max(2000)).max(200)]).optional(),
});

// POST — a source submits a new mentee. Created as an unassigned MENTEE tagged
// with this source; a mentor/admin picks them up and assigns project/company.
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== 'SOURCE') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const denied = await requireCapability(resolveOrgId(session), 'sourcing');
  if (denied) return denied;
  return await withTenantScope(session, async () => {
    const sourceId = await ownSourceId(session.user.id);
    if (!sourceId) return NextResponse.json({ error: 'No source' }, { status: 403 });

    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    const { fullName, email, university, department, skills } = parsed.data;

    // "Already exists" means IN THE SOURCE USER'S WORLD (#2590): the same
    // mailbox may hold an account in the other product, which is a different
    // person-record and no reason to refuse this submission.
    if (await emailTakenInOrgWorld(email.toLowerCase(), resolveOrgId(session))) {
      return NextResponse.json({ error: 'An account with this email already exists', code: 'email_taken' }, { status: 409 });
    }

    const password = await bcrypt.hash(randomBytes(18).toString('hex'), 10);
    const mentee = await createUser(prisma, {
      data: {
        email: email.toLowerCase(),
        fullName,
        role: 'MENTEE',
        sourceId,
        // The source's own tenant, by hand (#2542): with the flag off nothing
        // fills it in, and the admin's org-scoped candidate list would not
        // show a NULL-org mentee until the next deploy's backfill.
        orgId: resolveOrgId(session),
        university: university || null,
        department: department || null,
        // Split flexibly and capped, never refused: a source typing somebody
        // else's skills should not lose the whole submission over one entry
        // (@/lib/skills, #2314).
        skills: capSkills(skills),
        password,
      },
      select: { id: true, fullName: true, email: true, orgId: true, skills: true },
    }, { source: 'source', actorId: session.user.id });
    // Dual-write the canonical twin of the skill list (#1818).
    await syncUserSkills(mentee.id, mentee.orgId, Array.isArray(mentee.skills) ? (mentee.skills as string[]) : []);
    await logActivity({ action: 'source.mentee_added', actorId: session.user.id, actorEmail: session.user.email ?? null, targetType: 'user', targetId: mentee.id });

    // In-app only. Until now the submission reached an activity log and nobody's bell.
    const source = await prisma.source.findFirst({ where: withinTenant({ id: sourceId }, await tenantWhere(session)), select: { name: true } });
    const admins = await tenantAdminIds(mentee.orgId);
    await Promise.all(
      admins.map((id) => notify(id, 'source.menteeSubmitted', { name: mentee.fullName, source: source?.name ?? '' }, `/admin/candidates/${mentee.id}`)),
    );

    // Duplicate post-check (#841): fire-and-forget — the submission already
    // succeeded, admins just get a heads-up to review /admin/duplicates.
    // Never surfaced in the response the source sees.
    void (async () => {
      const matches = await findPossibleDuplicates({
        orgId: mentee.orgId,
        excludeId: mentee.id,
        fullName,
        email,
        university,
      });
      if (matches.length === 0) return;
      // The mentee's own org's admins only (#2542).
      const adminIds = await tenantAdminIds(mentee.orgId);
      await Promise.all(adminIds.map((id) => notify(id, 'duplicate.suspected', { name: fullName }, '/admin/duplicates')));
    })().catch((e) => logger.error('Duplicate post-check failed', { error: e }));

    return NextResponse.json({ mentee: { id: mentee.id, fullName: mentee.fullName, email: mentee.email } }, { status: 201 });
  });
}
