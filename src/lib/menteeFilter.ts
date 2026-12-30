// The one rule for narrowing a mentor's mentee rows (#1367).
//
// WHY THIS IS A LIB AND NOT TWO `useState` FILTERS
//   The mentor has two views over the same rows — the card grid at
//   /mentor/mentees and the stage board at /mentor/board. Both needed "find a
//   mentee by name", and writing that twice guarantees they drift: one folds
//   diacritics and the other doesn't, one searches the university and the other
//   doesn't, and the mentor learns to trust neither. So the *matching* lives
//   here (dependency-free, unit-tested in scripts/test/mentee-filter.test.mjs)
//   and each page owns only its own controls.
//
//   This is deliberately NOT a board hook: extracting the admin board's
//   search/hideEmpty state into `useBoardFilters()` is #2076's job. This module
//   holds no state and renders nothing, so the two cannot collide.
//
// SERVER-SIDE OR CLIENT-SIDE?
//   Client-side, and honestly so: GET /api/mentorship only paginates when the
//   caller passes `page`, and neither mentor surface does — both already hold
//   every relation the mentor can see. Filtering the loaded array therefore
//   searches *all* of the mentor's mentees, not just a visible page, so there is
//   nothing to disclaim in the UI. If either page ever starts paging, the search
//   has to move into the query in the same change.
//
// STAGE KEYS ARE NEVER NAMED HERE
//   Stages are per-tenant since #747. `stage` is whatever key the caller got
//   from `useResolvedStages()`, compared as an opaque string; the empty string
//   means "every stage". No canonical enum member appears in this file.

import { matchesSearch } from './searchText';

export const MENTEE_STATUS_FILTERS = ['ALL', 'ACTIVE', 'COMPLETED'] as const;
export type MenteeStatusFilter = (typeof MENTEE_STATUS_FILTERS)[number];

/** The shape both mentor surfaces already have on hand from /api/mentorship. */
export interface MenteeFilterRow {
  status?: string | null;
  pipelineStatus?: string | null;
  mentee: {
    fullName?: string | null;
    email?: string | null;
    university?: string | null;
  };
  /** The account behind the record; both surfaces show its name. */
  company?: { name?: string | null } | null;
}

export interface MenteeFilters {
  /** Raw text as typed — matched by `matchesSearch`. */
  search: string;
  status: MenteeStatusFilter;
  /** A resolved stage key, or '' for every stage. */
  stage: string;
}

export const EMPTY_MENTEE_FILTERS: MenteeFilters = { search: '', status: 'ALL', stage: '' };

/** Does one row match the query? An empty query matches everything. */
export function matchesMenteeQuery(row: MenteeFilterRow, query: string): boolean {
  return matchesSearch(query, [row.mentee.fullName, row.mentee.email, row.mentee.university, row.company?.name]);
}

/** Narrow the rows by search ∩ status ∩ stage. Input order is preserved. */
export function filterMenteeRows<T extends MenteeFilterRow>(rows: T[], filters: MenteeFilters): T[] {
  const q = filters.search.trim();
  if (!q && filters.status === 'ALL' && !filters.stage) return rows;
  return rows.filter(
    (row) =>
      (filters.status === 'ALL' || row.status === filters.status) &&
      (!filters.stage || row.pipelineStatus === filters.stage) &&
      matchesMenteeQuery(row, q),
  );
}

/** True when anything is narrowing the list — drives the "clear filters" button. */
export function hasActiveMenteeFilters(filters: MenteeFilters): boolean {
  return !!filters.search.trim() || filters.status !== 'ALL' || !!filters.stage;
}

export const MENTEE_SORTS = ['newest', 'name', 'contact', 'next'] as const;
export type MenteeSort = (typeof MENTEE_SORTS)[number];

export interface MenteeSortRow {
  mentee: { fullName: string };
  lastContactAt?: string | null;
  nextActionAt?: string | null;
}

/**
 * The rows in the chosen order; ties keep the server's (newest first).
 * `contact` puts whoever has waited longest first, so a pair that was never in
 * contact leads. `next` is the soonest follow-up first, pairs without one last.
 */
export function sortMenteeRows<T extends MenteeSortRow>(rows: T[], sort: MenteeSort, locale?: string): T[] {
  if (sort === 'newest') return rows;
  const time = (at: string | null | undefined, missing: number) => (at ? Date.parse(at) : missing);
  const by: Record<Exclude<MenteeSort, 'newest'>, (a: T, b: T) => number> = {
    name: (a, b) => a.mentee.fullName.localeCompare(b.mentee.fullName, locale, { sensitivity: 'base' }),
    contact: (a, b) => time(a.lastContactAt, 0) - time(b.lastContactAt, 0),
    next: (a, b) => time(a.nextActionAt, Number.MAX_SAFE_INTEGER) - time(b.nextActionAt, Number.MAX_SAFE_INTEGER),
  };
  return [...rows].sort(by[sort]);
}
