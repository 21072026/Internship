// The list a record was opened from: its address and the order of its rows, so the
// record page can go back to the same filters and on to the next row (docs/lists.md).
// Kept per tab, ids only; signing out empties it.

export interface ListWalk { href: string; ids: string[] }

const PREFIX = 'list-walk:';
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** What was stored for the list at `path`, or null when it is not that list's address or rows. */
export function parseWalk(path: string, text: string | null): ListWalk | null {
  try {
    const v = JSON.parse(text ?? 'null') as Partial<ListWalk> | null;
    if (!v || typeof v.href !== 'string' || !Array.isArray(v.ids)) return null;
    if (v.href !== path && !v.href.startsWith(`${path}?`)) return null;
    if (!v.ids.every((id) => typeof id === 'string' && ID.test(id))) return null;
    return { href: v.href, ids: v.ids };
  } catch { return null; }
}

/** Where `id` stands in the walk; null when the list did not hold it. */
export function placeInWalk(walk: ListWalk | null, id: string) {
  const at = walk ? walk.ids.indexOf(id) : -1;
  if (!walk || at < 0) return null;
  return { n: at + 1, total: walk.ids.length, prev: walk.ids[at - 1] ?? null, next: walk.ids[at + 1] ?? null };
}

export function readWalk(path: string): ListWalk | null {
  try { return parseWalk(path, sessionStorage.getItem(PREFIX + path)); } catch { return null; }
}

export function saveWalk(path: string, walk: ListWalk): void {
  try { sessionStorage.setItem(PREFIX + path, JSON.stringify(walk)); } catch { /* private mode: a plain back link */ }
}

export function forgetWalks(): void {
  try { Object.keys(sessionStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* nothing kept */ }
}
