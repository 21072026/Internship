import { LIST_SORTS, type ListSort } from './listSort';
import { CLOSE_LATE_FILTER, NOTICE_GIVEN_FILTER, TRIAL_ENDING_FILTER } from './customerDates';
import { ENDING_FILTER } from './relationEnding';
import { FOLLOW_UP_LATE_FILTER, isUnassignedFilter } from './unassignedCandidates';

// A list narrowed to "the day has come" reads by that day: the longest overdue
// or the soonest to end first. Client-safe; the same rule orders the candidates
// and the mentorships (docs/lists.md).

export type DueSort = ListSort | 'due';

/** The day each such filter is about, as an order of the relations behind it. */
const DAY_ORDER = {
  [FOLLOW_UP_LATE_FILTER]: { nextActionAt: 'asc' },
  [ENDING_FILTER]: { expectedEndDate: 'asc' },
  [TRIAL_ENDING_FILTER]: { trialEndsAt: 'asc' },
  [NOTICE_GIVEN_FILTER]: { contractEndsAt: 'asc' },
  [CLOSE_LATE_FILTER]: { value: { expectedCloseOn: 'asc' } },
} as const;

/** The order of a filter's own day; null where the filter names none. */
export function dueOrderBy(filter: string | null | undefined) {
  const day = Object.entries(DAY_ORDER).find(([key]) => key === filter)?.[1];
  return day ? [day, { id: 'asc' as const }] : null;
}

/** The order to use: what was asked for, else by day where the filter has one, else the list's own. */
export function dueSort(raw: string | null | undefined, filter: string | null | undefined, fallback: ListSort = 'newest'): DueSort {
  return LIST_SORTS.find((s) => s === raw) ?? (dueOrderBy(filter) ? 'due' : fallback);
}

/** The candidates list. The unassigned queue reads oldest-registered first: the longest wait. */
export function candidateSort(raw: string | null | undefined, status: string | null | undefined): DueSort {
  return dueSort(raw, status, isUnassignedFilter(status) ? 'oldest' : 'newest');
}
