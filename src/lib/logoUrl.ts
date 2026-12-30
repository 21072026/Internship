// Which stored logo address a page can show (#4558). Dependency-free.
//
// The enforced policy is `img-src 'self' data: blob:` (src/lib/cspPolicy.cjs),
// so an address on another website is blocked in every browser and renders as a
// broken image. Such an address is still good for e-mails and certificates; a
// page treats it as "no logo" and shows its fallback.

export function shownLogoUrl(url: string | null | undefined): string | null {
  const value = url?.trim();
  if (!value) return null;
  if (value.startsWith('data:image/')) return value;
  return value.startsWith('/') && !value.startsWith('//') ? value : null;
}
