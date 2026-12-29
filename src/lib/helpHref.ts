/**
 * The help page, opened at the section for the page in view (#4287). The section
 * itself is picked on the server (`sectionForPage`, src/lib/helpGuides.ts), so
 * the guide registry stays out of the browser. Pure.
 */
export function helpHrefFrom(pathname: string | null): string {
  return !pathname || pathname === '/' || pathname.startsWith('/help') ? '/help' : `/help?from=${encodeURIComponent(pathname)}`;
}
