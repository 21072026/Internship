import { NextResponse } from 'next/server';
import { IS_DEMO_MODE } from '@/lib/demoMode';

/**
 * The refusal for a form that carries a file on the public demo, or null.
 *
 * A route that only stores a file is refused by path (DEMO_BLOCKED_WRITES). A
 * route that also takes plain text (a message, a support reply, an announcement)
 * has to stay open for the text, and the middleware cannot read the body: such a
 * route asks here once it knows how many files came with it.
 * `npm run check:demo-blocklist` fails on a route that reads a form and does neither.
 */
export function demoFileRefusal(fileCount: number): NextResponse | null {
  if (!IS_DEMO_MODE || fileCount === 0) return null;
  return NextResponse.json(
    { error: 'This is a shared demo, so files cannot be uploaded here.', code: 'demo_blocked' },
    { status: 403 },
  );
}
