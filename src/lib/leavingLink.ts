/**
 * Where a click leads when it would replace this page inside the app (#4521), or
 * null when the page stays: another tab, a download, another site (the browser
 * asks there), or a link that only changes the query or the hash.
 */
export function inAppNavigation(
  e: Pick<MouseEvent, 'defaultPrevented' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'target'>,
  here: string,
): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return null;
  const from = new URL(here);
  const to = new URL(link.href, here);
  if (to.origin !== from.origin || to.pathname === from.pathname || to.pathname.startsWith('/api/')) return null;
  return to.pathname + to.search + to.hash;
}
