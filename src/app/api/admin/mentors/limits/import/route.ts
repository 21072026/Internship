import { withRequestScope } from '@/lib/requestContext';
import { requireCapability } from '@/lib/capabilityGate';
import { MENTOR_LIMITS_IMPORT_MAX_CHARS, MENTOR_LIMITS_IMPORT_MAX_ROWS } from '@/lib/mentorLimitsImport';
import { runMentorLimitsImport } from '@/lib/mentorLimitsImportStore';
import { runCsvImportRoute } from '@/lib/csvImportRoute';
import { requirePermission } from '@/lib/authz';

// POST /api/admin/mentors/limits/import — per-mentor load limits by CSV (#1808).
// Columns: email + any of mentorCapacity, selfMatchLimit, acceptingMentees
// (User) and minNoticeMinutes, maxPerMonth (the mentor's MentorBookingPolicy,
// #2003). `apply` absent/false is the dry run — the SAME runImport() call with
// a writer that does not write (src/lib/mentorLimitsImportStore.ts); only a
// second call with `apply: true` writes. An unknown address is reported as SKIP
// `not_found`, never created. Free core: no plan gate.
//
// Bounds: ADMIN only, checked here; text and row count capped; rate-limited per
// admin. The activity log gets counts only.

export async function POST(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('user.write', { request });
    if ('error' in gate) return gate.error;
    return runCsvImportRoute(request, gate.session, {
      bucket: 'mentor-limits-import',
      name: 'mentor_limits',
      maxChars: MENTOR_LIMITS_IMPORT_MAX_CHARS,
      maxRows: MENTOR_LIMITS_IMPORT_MAX_ROWS,
      gate: (orgId) => requireCapability(orgId, 'mentorship'),
      run: runMentorLimitsImport,
    });
  });
}
