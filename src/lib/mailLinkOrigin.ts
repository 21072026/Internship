/**
 * The origin a link inside a mail points at.
 *
 * `origin` is the recipient's own product (#2590): one address can hold an
 * internship account and a marketing account, and a link must open the product
 * THAT account lives in. The sender knows the recipient's organization, resolves
 * it (`appOriginForOrg()`, src/lib/orgLinkOrigin.ts) and hands it over, so the
 * link builders stay free of any database read. Omitted, it is the deployment's
 * default, the internship product.
 */
export function mailLinkOrigin(origin?: string | null): string {
  return origin || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
}
