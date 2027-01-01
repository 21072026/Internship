// "Unassigned" candidates (#1440) — client-safe, no Prisma import.
//
// A candidate is unassigned when they have no ACTIVE relation. A finished
// (COMPLETED) pairing does not count: that person can be matched again, and an
// admin looking for "who is waiting?" wants them in the queue. Only the LIST
// semantics change here; the portal's own reading of a finished pairing
// (#1397/#1408) is untouched. The one closed record that does count is a lost
// deal (#2847): the lead is not waiting for an owner, its deal was lost.
//
// The stage filter of /admin/candidates and `GET /api/candidates?status=`
// carry this value in the same parameter as a stage key. It is not a stage key
// and never can be one: keys are upper-case (`APPLICATION_100`, a tenant's own
// `[A-Za-z0-9_]+`), and this value is reserved lower-case.

import { nextActionOverdueBefore } from './nextActionRule';
import { parseListSort, type ListSort } from './listSort';
import { openOrStandingLossWhere } from './winBackRule';

export const UNASSIGNED_FILTER = 'unassigned';

export function isUnassignedFilter(value: string | null | undefined): boolean {
  return value === UNASSIGNED_FILTER;
}

/** The other reserved value: an open relation past its stage deadline (`overdueStageWhere()`). */
export const OVERDUE_FILTER = 'overdue';

export function isOverdueFilter(value: string | null | undefined): boolean {
  return value === OVERDUE_FILTER;
}

/** The third: an open relation without contact for the organisation's reminder period (`quietRelationWhere()`). */
export const QUIET_FILTER = 'quiet';

export function isQuietFilter(value: string | null | undefined): boolean {
  return value === QUIET_FILTER;
}

/** An open relation whose follow-up day has passed, and one that has none planned (`followUpFilterWhere()`). */
export const FOLLOW_UP_LATE_FILTER = 'follow-up-late';
export const NO_FOLLOW_UP_FILTER = 'no-follow-up';

/**
 * Open records whose mentor / owner can no longer sign in. Switching an account
 * off asks about them once, a directory sync or a skipped question does not, and
 * every staff list hides an archived account from then on.
 */
export const OWNER_OFF_FILTER = 'owner-off';
export const ownerOffWhere = () => ({
  status: 'ACTIVE' as const,
  mentor: { is: { isActive: false } },
  mentee: { is: { isActive: true } },
});

/** The relation `where` of those two; null for any other value. `stopped`: the stages nobody is followed up at (`stoppedStageKeys()`). */
export function followUpFilterWhere(value: string | null | undefined, stopped: string[], now: number = Date.now()) {
  const open = { status: 'ACTIVE' as const, pipelineStatus: { notIn: stopped } };
  if (value === FOLLOW_UP_LATE_FILTER) return { ...open, nextActionAt: { lt: nextActionOverdueBefore(now) } };
  if (value === NO_FOLLOW_UP_FILTER) return { ...open, nextActionAt: null };
  return null;
}

/** The User `where` fragment: no open relation and no lost deal. */
export function unassignedMenteeWhere() {
  return { menteeRelations: { none: openOrStandingLossWhere() } };
}

/** List order. The unassigned queue reads oldest-registered first: the longest wait. */
export function candidateSort(raw: string | null | undefined, status: string | null | undefined): ListSort {
  return parseListSort(raw, isUnassignedFilter(status) ? 'oldest' : 'newest');
}
