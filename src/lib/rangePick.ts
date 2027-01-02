import { useRef, type ChangeEvent } from 'react';

/** The rows between the box ticked last and this one, both included; only this one when there is no such box on the list. */
export function rangeBetween(ids: readonly string[], last: string | null, id: string): string[] {
  const from = last === null ? -1 : ids.indexOf(last);
  const to = ids.indexOf(id);
  if (from < 0 || to < 0) return [id];
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/**
 * Shift and a click tick (or untick) every row since the last box, as in a mailbox.
 * `ids` are the rows in the order they are shown; `change` gets the rows this
 * click is about and whether they are ticked now.
 */
export function useRangePick(ids: readonly string[], change: (rows: string[], on: boolean) => void) {
  const last = useRef<string | null>(null);
  return (id: string) => (event: ChangeEvent<HTMLInputElement>) => {
    // React tells a checkbox's change from its click, which knows the key.
    const shift = (event.nativeEvent as MouseEvent).shiftKey === true;
    const rows = shift ? rangeBetween(ids, last.current, id) : [id];
    last.current = id;
    change(rows, event.target.checked);
  };
}

/** `selected` with the rows added or taken out, each once. */
export function withRows(selected: readonly string[], rows: readonly string[], on: boolean): string[] {
  const rest = selected.filter((id) => !rows.includes(id));
  return on ? [...rest, ...rows] : rest;
}
