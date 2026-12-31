// The records this browser opened last, for the empty search box. Only the kind
// and the id are kept, never a name: the names come from /api/search/recent, which
// answers for the records the caller may open now. Signing out empties the list.

export const RECENT_KINDS = ['person', 'relation', 'company', 'requisition', 'campaign'] as const;
export type RecentKind = (typeof RECENT_KINDS)[number];
export interface RecentRef { kind: RecentKind; id: string }

export const RECENT_STORAGE_KEY = 'recent-records';
/** Kept, and the most one request may ask for; the box shows RECENT_SHOWN. */
export const RECENT_KEPT = 12;
export const RECENT_SHOWN = 6;

const ID = '[A-Za-z0-9_-]{8,64}';
const PAGES: [RegExp, RecentKind][] = [
  [new RegExp(`^/admin/(?:candidates|mentors)/(${ID})$`), 'person'],
  [new RegExp(`^/(?:mentor/mentees|sales/leads)/(${ID})$`), 'relation'],
  [new RegExp(`^/(?:admin/companies|sales/accounts)/(${ID})$`), 'company'],
  [new RegExp(`^/admin/requisitions/(${ID})$`), 'requisition'],
  [new RegExp(`^/admin/acquisition/(${ID})$`), 'campaign'],
];

/** The record a page is about, or null for every other page. */
export function recordOfPath(pathname: string): RecentRef | null {
  for (const [page, kind] of PAGES) {
    const id = page.exec(pathname)?.[1];
    if (id) return { kind, id };
  }
  return null;
}

export const refKey = (r: RecentRef) => `${r.kind}:${r.id}`;

/** `person:abc,company:def` → refs; anything unreadable or repeated is dropped. */
export function parseRefs(text: string | null | undefined): RecentRef[] {
  const seen = new Map<string, RecentRef>();
  for (const part of (text ?? '').split(',')) {
    const m = new RegExp(`^([a-z]+):(${ID})$`).exec(part);
    if (m && (RECENT_KINDS as readonly string[]).includes(m[1])) seen.set(part, { kind: m[1] as RecentKind, id: m[2] });
  }
  return [...seen.values()].slice(0, RECENT_KEPT);
}

/** The list after opening `ref`: newest first, each record once. */
export function withRecent(list: RecentRef[], ref: RecentRef): RecentRef[] {
  return [ref, ...list.filter((r) => refKey(r) !== refKey(ref))].slice(0, RECENT_KEPT);
}

export function readRecent(): RecentRef[] {
  try { return parseRefs(localStorage.getItem(RECENT_STORAGE_KEY)); } catch { return []; }
}

export function rememberPath(pathname: string): void {
  const ref = recordOfPath(pathname);
  if (!ref) return;
  try { localStorage.setItem(RECENT_STORAGE_KEY, withRecent(readRecent(), ref).map(refKey).join(',')); } catch { /* private mode: no list */ }
}

export function forgetRecent(): void {
  try { localStorage.removeItem(RECENT_STORAGE_KEY); } catch { /* nothing kept */ }
}
