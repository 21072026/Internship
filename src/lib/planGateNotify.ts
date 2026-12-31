import { notifyEvent } from '@/lib/notifications/router';
import { tenantAdminIds } from '@/lib/tenantAdmins';

// FREE CORE (#1745, #3270): when a participant hits a plan cap, the participant
// is told only that there is no room right now, and the commercial half — the
// cap, the plan, the way out — goes to the org's admins here, on the bell and by
// mail: an applicant was turned away, and an admin who is not signed in would
// learn it days later. At most one of each kind per admin and day (UTC), so a
// busy link or a mentee retrying the form floods neither.
export type HeldByPlanEvent = 'plan_limit.application_held' | 'plan_limit.project_held';

export async function notifyAdminsHeldByPlan(orgId: string | null, type: HeldByPlanEvent, limit: number | null): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  await notifyEvent(await tenantAdminIds(orgId), type, { limit: String(limit ?? '') }, { orgId, dedupeKey: `${type}:${day}` });
}
