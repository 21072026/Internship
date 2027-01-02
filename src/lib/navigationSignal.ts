// redirect(), notFound(), forbidden() and unauthorized() are thrown, and Next
// names them in the error's `digest`. Thrown inside a streamed boundary, React
// reports them to the window as "error #419" although the page answers as it
// should, so they are never an error to record or to write a mail about.

const SIGNAL = /^NEXT_(REDIRECT|HTTP_ERROR_FALLBACK|NOT_FOUND)(;|$)/;

export function isNavigationSignal(error: unknown): boolean {
  const digest = error && typeof error === 'object' ? (error as { digest?: unknown }).digest : undefined;
  return typeof digest === 'string' && SIGNAL.test(digest);
}
