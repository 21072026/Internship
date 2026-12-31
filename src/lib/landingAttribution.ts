import { utmFromSearch, type UtmKey } from '@/lib/inquiryAttribution';

// Where this visit started, for the enquiry forms (#2569).
//
// A visitor arrives on `/?utm_source=…`, reads two pages and only then opens a
// form, whose own address carries no parameters any more. The value is kept in
// MODULE MEMORY, which survives client-side navigation and nothing else: no
// cookie and no web storage, so there is nothing on the device to ask consent
// for (§ 25 TDDDG). A reload or a new tab forgets it.
let first: Partial<Record<UtmKey, string>> | null = null;
/** The page of ours the visit started on; '' when it cannot be told (a reload). */
let entry: string | null = null;

function readEntryPath(): string {
  // A reload forgot where the visit began, and the page it happened on is not it.
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (nav?.type === 'reload') return '';
  // A link opened in a new tab: the visit started on the page that carried it.
  if (document.referrer) {
    const from = new URL(document.referrer);
    if (from.host === window.location.host) return from.pathname;
  }
  return window.location.pathname;
}

/** Called by the public chrome on the first page of a visit, and by a form that is that page. */
export function landingEntryPath(): string {
  entry ??= readEntryPath();
  return entry;
}

/** Called by the public chrome on every page; the first campaign seen wins. */
export function rememberLandingAttribution(search: string): void {
  landingEntryPath();
  if (first) return;
  const utm = utmFromSearch(search);
  if (Object.keys(utm).length > 0) first = utm;
}

/** The form's own address first, then what the visit started with. */
export function landingAttribution(search: string): Partial<Record<UtmKey, string>> {
  const own = utmFromSearch(search);
  return Object.keys(own).length > 0 ? own : first ?? {};
}
