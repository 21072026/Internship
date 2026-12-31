// The order of a table sorted by its column headers (docs/lists.md, "Columns").

export type SortValue = string | number | boolean | Date | null | undefined;
/** `''` = the order the rows came in, `name` = ascending, `-name` = descending. */
export type SortState = string;

const scalar = (v: SortValue) => (v instanceof Date ? v.getTime() : typeof v === 'boolean' ? Number(v) : v);

/** A copy of `rows` in order; an empty value stays last in both directions, equal rows keep their places. */
export function sortRows<T>(rows: readonly T[], value: ((row: T) => SortValue) | undefined, descending: boolean, locale?: string): T[] {
  if (!value) return [...rows];
  const text = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const empty = (v: SortValue) => v === null || v === undefined || v === '';
  return rows
    .map((row) => ({ row, v: scalar(value(row)) }))
    .sort((a, b) => {
      if (empty(a.v) || empty(b.v)) return Number(empty(a.v)) - Number(empty(b.v));
      const order = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : text.compare(String(a.v), String(b.v));
      return descending ? -order : order;
    })
    .map(({ row }) => row);
}

/** One more click on a header: first direction, the other one, then the rows' own order again. */
export function nextSort(state: SortState, key: string, descendingFirst: boolean): SortState {
  const [first, second] = descendingFirst ? [`-${key}`, key] : [key, `-${key}`];
  return state === first ? second : state === second ? '' : first;
}

/** Numbers read best from the largest, text from A. */
export function startsDescending<T>(rows: readonly T[], value: (row: T) => SortValue): boolean {
  const v = rows.map(value).find((x) => x !== null && x !== undefined && x !== '');
  return typeof v === 'number' || typeof v === 'boolean' || v instanceof Date;
}
