'use client';

/**
 * Renders its children, nothing else. Put it around a server component that
 * awaits and would otherwise be a direct child of a plain element in a client
 * tree. Such a child reaches the browser as a lazy reference; when it is not
 * there yet, React retries the element around it without moving its hydration
 * cursor back, reports a mismatch (error #418) and throws the server's HTML for
 * the whole page away. Suspended under a component instead, the retry is clean.
 *
 * The client bundle carries a fix for this now (LATE_CHILD in
 * scripts/react-dom-ping-loader.cjs), so a new place does not need a slot.
 */
export function HydrationSlot({ children }: { children: React.ReactNode }) {
  return children;
}
