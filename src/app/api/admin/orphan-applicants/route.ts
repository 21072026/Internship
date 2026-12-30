import { NextResponse } from 'next/server';
import { withTenantScope } from '@/lib/orgContext';
import { resolveSettingRaw } from '@/lib/settingsResolver';
import { tenantWhere } from '@/lib/tenantFilter';
import { requirePermission } from '@/lib/authz';
import { resolveOrgId } from '@/lib/orgScope';
import { shellCapabilities } from '@/lib/shellCapabilities';
import {
  ORPHAN_ANONYMIZE_PER_RUN,
  ORPHAN_APPLICANT_GRACE_DAYS,
  ORPHAN_GRACE_SETTING_KEY,
  countOrphanApplicants,
  listOrphanApplicants,
} from '@/lib/orphanApplicant';

// GET — the DRY RUN (#1780).
//
// Every orphan applicant account, whatever its age, with the count and the
// number of days each one has left before the nightly retention sweep
// anonymizes it. Read-only on purpose: this route never erases anything, and
// the per-row actions on the page it feeds go to the endpoints that already
// exist (`POST /api/admin/users/[id]/erase` for the erasure gates,
// `POST /api/admin/users/[id]/reset-password` to send an activation link).
// There is no second deletion path.
//
// It shares `listOrphanApplicants()` with the sweep, so the list an admin reads
// and the set the job takes cannot drift apart — and it reads the grace period
// from the same (global) layer the sweep reads it from, so the countdown it
// prints is the countdown that fires.
//
// The list is capped: a backlog of thousands is a number to act on, not a page
// to scroll, and `total` reports the real size either way.
const MAX_ROWS = 200;

export async function GET(request: Request) {
  const gate = await requirePermission('user.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
    // Read from the GLOBAL layer explicitly (`orgId: null`), because that is
    // the only layer the sweep can see: `runRetentionPrune` calls
    // `getSettings()` with no org bound. Resolving tenant → global here instead
    // would let this page count down from a window that never fires — the one
    // way the page and the job could still disagree once they share the rule.
    const parsed = Number.parseInt(await resolveSettingRaw(ORPHAN_GRACE_SETTING_KEY, { orgId: null }), 10);
    // Same fallback contract as the retention runner: an unusable setting must
    // widen nothing and shorten nothing.
    const graceDays =
      Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : ORPHAN_APPLICANT_GRACE_DAYS;

    // The sweep's own cutoff, computed the same way the runner computes it —
    // so "due" here means precisely "the next run takes this one".
    const cutoff = new Date(Date.now() - graceDays * 24 * 60 * 60 * 1000);
    // The caller's own tenant (#2542): the sweep erases for every org, but an
    // admin reviews — and can erase from this panel — only their own org's
    // applicants. Unscoped, this listed another product's people by name and
    // address, with the erase control next to each.
    const tenant = await tenantWhere(session);
    const [items, total, due] = await Promise.all([
      listOrphanApplicants({ graceDays, take: MAX_ROWS, tenant }),
      countOrphanApplicants(undefined, tenant),
      // Counted in the database rather than over `items`, or a truncated list
      // would under-report the number that is about to be erased.
      countOrphanApplicants(cutoff, tenant),
    ]);

    return NextResponse.json({
      // /apply belongs to the mentorship module. Without it the panel is empty by
      // nature and is not drawn, unless accounts are left that the sweep will take.
      applies: total > 0 || (await shellCapabilities(resolveOrgId(session))).includes('mentorship'),
      graceDays,
      total,
      due,
      // What ONE run actually takes. `due` can be far larger than this on the
      // first run against a backlog, and "800 will be anonymised tonight" when
      // 200 will is wrong in exactly the situation an admin most needs it right.
      perRun: ORPHAN_ANONYMIZE_PER_RUN,
      truncated: total > items.length,
      items,
    });
  });
}
