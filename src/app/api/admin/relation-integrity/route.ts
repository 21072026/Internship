import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere } from '@/lib/tenantFilter';
import { findMenteesWithMultipleActiveMentors } from '@/lib/activeMentorship';

// GET — READ-ONLY integrity report for "one mentee, at most one ACTIVE mentor"
// (#419). This is how an operator learns whether the LIVE database violates the
// invariant: a row older than the guards, or written past the application.
//
// There is no POST, PUT or DELETE on this route, and there never should be:
// remediation is the existing "Mark complete" action on /admin/mentorship,
// which writes a real StatusChange and an honest completedAt. Deciding which of
// two mentors is the real one is not a thing an endpoint may do unattended.
//
// The report shares its `status: 'ACTIVE'` filter with every write guard via
// src/lib/activeMentorship.ts — if the two definitions drifted by one status
// value, this would call a violation clean.
// The same numbers are printed on every deploy by
// prisma/check-active-mentor-duplicates.mjs.
export async function GET(request: Request) {
  const gate = await requirePermission('analytics.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  // An admin sees their own org's violations. That used to be left to the
  // tenant middleware, which is dormant with MT_ENFORCE_ISOLATION off, so the
  // report listed every tenant's mentees and mentors (#2542 follow-up); the
  // tenant is now passed by hand. The deploy-time
  // script runs unscoped and is the cross-tenant view.
  return await withTenantScope(session, async () => {
    const report = await findMenteesWithMultipleActiveMentors(prisma, await tenantWhere(session));
    return NextResponse.json(report);
  });
}
