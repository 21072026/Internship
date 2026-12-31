import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';

/**
 * A short name for exactly this content (#4914). A route whose PUT replaces a
 * whole document (a stage list, a form, a template) hands it out with the GET and
 * gets it back as `base`: when the stored document is another one by then,
 * somebody else saved in between, and saving would throw their work away.
 */
export function contentVersion(content: unknown): string {
  return createHash('sha256').update(JSON.stringify(content) ?? '').digest('hex').slice(0, 24);
}

/** The body field. Left out = the writer knows, or does not read first (an API caller). */
export const baseSchema = z.string().max(64).optional();

/** The refusal when `base` is not what is stored now; null = go on. */
export function editedMeanwhile(base: string | undefined, stored: string): NextResponse | null {
  if (base === undefined || base === stored) return null;
  return NextResponse.json({ error: 'Somebody else saved this in the meantime', code: 'edited_meanwhile' }, { status: 409 });
}
