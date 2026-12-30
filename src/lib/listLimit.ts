// A list that shows its newest rows only has to say so, and has to offer the
// rest: a support ticket beyond the first hundred was simply not there.
//
// The route asks for one row more than it returns, so "there are more" costs no
// second query; the screen puts `<ListCapNote>` under the list and asks again
// with a higher `?limit=`.

/** How far "Show more" goes. Beyond it a filter or a search is the way. */
export const LIST_LIMIT_MAX = 500;

/** `?limit=` of a list request: never below the list's own size, never above the ceiling. */
export function readListLimit(request: Request, base: number): number {
  const asked = Number(new URL(request.url).searchParams.get('limit'));
  if (!Number.isInteger(asked)) return base;
  return Math.min(Math.max(asked, base), LIST_LIMIT_MAX);
}

/** Splits the extra row off again. */
export function capRows<T>(rows: T[], limit: number): { rows: T[]; hasMore: boolean } {
  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}
