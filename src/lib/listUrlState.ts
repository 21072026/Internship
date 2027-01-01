// A list's state in its address (docs/lists.md): which filters, which order,
// which page. Pure; the hook around it is src/lib/useListState.ts.

export type ListValues = Record<string, string>;
type Params = { get(key: string): string | null };

/** Longest value read from an address; a filter is a word or an id. */
const MAX_VALUE = 200;

/** The state an address asks for: what it names, and the default for the rest. */
export function readListState<T extends ListValues>(defaults: T, params: Params): T {
  const out: ListValues = {};
  for (const key of Object.keys(defaults)) out[key] = params.get(key)?.slice(0, MAX_VALUE) ?? defaults[key];
  return out as T;
}

/**
 * The query string for a state: only what differs from the default is written,
 * and parameters the list does not own (`?new=lead`) stay as they are.
 */
export function listStateQuery<T extends ListValues>(defaults: T, values: T, current = ''): string {
  const params = new URLSearchParams(current);
  for (const key of Object.keys(defaults)) {
    if (values[key] === defaults[key]) params.delete(key);
    else params.set(key, values[key]);
  }
  return params.toString();
}

/** A change to the state. Any filter or order change starts again at the first page. */
export function changeListState<T extends ListValues>(defaults: T, values: T, patch: Partial<T>): T {
  const next = { ...values, ...patch };
  if ('page' in defaults && !('page' in patch)) (next as ListValues).page = defaults.page;
  return next;
}

/** `value` when the list knows it, else the fallback: an address can say anything. */
export function knownValue<K extends string>(value: string | undefined, known: readonly K[], fallback: K): K {
  return known.find((k) => k === value) ?? fallback;
}

/** A real calendar day, `YYYY-MM-DD`. */
export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
}

/** The page number an address names: a whole number from 1, bounded so no offset overflows. */
export function pageNumber(value: string | null | undefined): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 100_000) : 1;
}
