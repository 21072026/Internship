import { utmFromSearch, type UtmKey } from '@/lib/inquiryAttribution';

// Where this visit started, for the enquiry forms (#2569).
//
// A visitor arrives on `/?utm_source=…`, reads two pages and only then opens a
// form, whose own address carries no parameters any more. The value is kept in
// MODULE MEMORY, which survives client-side navigation and nothing else: no
// cookie and no web storage, so there is nothing on the device to ask consent
// for (§ 25 TDDDG). A reload or a new tab forgets it.
let first: Partial<Record<UtmKey, string>> | null = null;

/** Called by the public chrome on every page; the first campaign seen wins. */
export function rememberLandingAttribution(search: string): void {
  if (first) return;
  const utm = utmFromSearch(search);
  if (Object.keys(utm).length > 0) first = utm;
}

/** The form's own address first, then what the visit started with. */
export function landingAttribution(search: string): Partial<Record<UtmKey, string>> {
  const own = utmFromSearch(search);
  return Object.keys(own).length > 0 ? own : first ?? {};
}
