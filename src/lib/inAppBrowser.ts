// Is this page open INSIDE another app (Instagram, Facebook, LinkedIn, any
// Android web view, our own app)? Google refuses its sign-in there and answers
// with its own "403: disallowed_useragent" page, so the visitor who tapped a
// link in a feed met an error in a foreign design and no way on.
//
// Only marks that name such a browser count. "An iPhone without `Safari/`" is NOT
// one: a site added to the home screen looks the same, and Google works there.
const IN_APP = /; wv\)|\bFBA[NV]\/|\bInstagram\b|\bLinkedInApp\b|\bInternCRMApp\//;

export function isInAppBrowser(userAgent: string | null | undefined): boolean {
  return typeof userAgent === 'string' && IN_APP.test(userAgent);
}
