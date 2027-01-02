import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { accountNoteFacts, accountNotesGate, addAccountNote } from '@/lib/accountNotes';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { mayWriteAccountNote, parseAccountNote } from '@/lib/accountNoteRule';

// POST { body, kind?, happenedAt? } — a note on an account (#4162,
// src/lib/accountNoteRule.ts). The caller's own org only;
// outside a sales product only its administrators (accountNotesGate).
// Somebody who may not write here gets the same 404 as an id that does not
// exist. The pages read the list on the server (accountNotesFor).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await accountNotesGate(session);
    if (!g.ok) return g.response;
    const { id } = await params;
    const parsed = parseAccountNote(await request.json().catch(() => null), new Date(), TEXT_LIMITS.accountNote);
    if (!parsed.ok) return NextResponse.json({ error: 'Invalid note', code: parsed.code }, { status: 400 });
    return withTenantScope(session, async () => {
      const found = await accountNoteFacts(session, id);
      if (!found || !mayWriteAccountNote(found.facts)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const { kind, body, happenedAt } = parsed;
      const noteId = await addAccountNote(found.company, g.userId, { kind, body, happenedAt });
      return NextResponse.json({ id: noteId }, { status: 201 });
    });
  });
}
