import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { sessionCan } from '@/lib/authz';
import { relationSubject } from '@/lib/authzRule';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { inCallerTenant } from '@/lib/tenantFilter';
import {
  buildRelationTimeline,
  DEFAULT_TIMELINE_LIMIT,
  MAX_TIMELINE_LIMIT,
  type TimelineViewerRole,
} from '@/lib/relationTimeline';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { logger } from '@/lib/logger';

// GET /api/mentorship/<id>/timeline — the merged history of one pairing (#1702).
//
// Query: ?kinds=stage,meeting  &limit=20  &cursor=<opaque from nextCursor>
//
// The merge, the ordering and the per-role redaction all happen in
// lib/relationTimeline.ts. This handler only answers "who is asking, and about
// which relation" — the same three-way check the relation detail route makes.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    return await withTenantScope(session, async () => {
      const relation = await prisma.mentorshipRelation.findUnique({
        where: { id },
        select: { id: true, mentorId: true, menteeId: true, orgId: true, cohortId: true, companyId: true },
      });
      // Another tenant's relation answers exactly like a missing one — the
      // ADMIN branch below is "any relation of my tenant" (#2542 follow-up).
      if (!relation || !(await inCallerTenant(relation.orgId, resolveOrgId(session)))) {
        return NextResponse.json({ error: 'Relation not found' }, { status: 404 });
      }

      // Admin reach from the permission rule, asked WITH the relation (#1700):
      // an org admin of its tenant, or a PROGRAM_ADMIN whose grant covers its
      // programme or company — the subject-less question refused every one.
      const isAdmin = await sessionCan(session, 'program.read', relationSubject(relation));

      // The viewer's role *for this relation*, not their global role: an admin
      // sees everything, a mentor or mentee only their own pairing. Admin wins
      // first so a dual-role admin never gets the narrower list.
      let role: TimelineViewerRole | null = null;
      if (isAdmin) role = 'ADMIN';
      else if (relation.mentorId === session.user.id) role = 'MENTOR';
      else if (relation.menteeId === session.user.id) role = 'MENTEE';
      // Anyone else reads it as missing (#1700) — a 403 would confirm the id.
      if (!role) return NextResponse.json({ error: 'Relation not found' }, { status: 404 });

      const sp = new URL(request.url).searchParams;
      const kinds = sp.getAll('kinds').flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);
      const rawLimit = Number(sp.get('limit'));
      const limit = Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(MAX_TIMELINE_LIMIT, Math.floor(rawLimit))
        : DEFAULT_TIMELINE_LIMIT;

      const page = await buildRelationTimeline({
        relationId: id,
        role,
        viewerId: session.user.id,
        kinds,
        capabilities: await shellCapabilities(session.user.orgId),
        limit,
        cursor: sp.get('cursor'),
      });

      return NextResponse.json(page);
    });
  } catch (error) {
    logger.error('Relation timeline error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
