// The orders a list of people offers (docs/lists.md). Client-safe and pure.
//
// Every order ends in the id: rows written in one go share a timestamp, names
// repeat, and MySQL may return tied rows differently for each page, so a row
// could show twice and another never.

export const LIST_SORTS = ['newest', 'oldest', 'name'] as const;
export type ListSort = (typeof LIST_SORTS)[number];

/** `?sort=` → an order; anything unknown is the list's own default. */
export function parseListSort(raw: string | null | undefined, fallback: ListSort = 'newest'): ListSort {
  return LIST_SORTS.find((s) => s === raw) ?? fallback;
}

/** User rows. */
export function userOrderBy(sort: ListSort): ({ createdAt: 'asc' | 'desc' } | { fullName: 'asc' } | { id: 'asc' })[] {
  return [sort === 'name' ? { fullName: 'asc' } : { createdAt: sort === 'oldest' ? 'asc' : 'desc' }, { id: 'asc' }];
}

/** Mentorship rows: their age is the pair's start, their name the mentee's. */
export function relationOrderBy(sort: ListSort): ({ startDate: 'asc' | 'desc' } | { mentee: { fullName: 'asc' } } | { id: 'asc' })[] {
  return [sort === 'name' ? { mentee: { fullName: 'asc' } } : { startDate: sort === 'oldest' ? 'asc' : 'desc' }, { id: 'asc' }];
}
