import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { accountNoteFacts, accountNotesGate, deleteAccountNote, updateAccountNote } from '@/lib/accountNotes';
import { mayReadAccountNotes, parseAccountNote } from '@/lib/accountNoteRule';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { logActivity } from '@/lib/activity';

// PATCH { body, kind?, happenedAt? } — its author corrects a note: the words, what
// it was and when (mayEditAccountNote). Same shape and checks as writing one.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await accountNotesGate(session);
    if (!g.ok) return g.response;
    const { id, noteId } = await params;
    const parsed = parseAccountNote(await request.json().catch(() => null), new Date(), TEXT_LIMITS.accountNote);
    if (!parsed.ok) return NextResponse.json({ error: 'Invalid note', code: parsed.code }, { status: 400 });
    return withTenantScope(session, async () => {
      const found = await accountNoteFacts(session, id);
      if (!found || !mayReadAccountNotes(found.facts)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const { kind, body, happenedAt } = parsed;
      const result = await updateAccountNote(id, noteId, found.facts, g.userId, { kind, body, happenedAt });
      if (result === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 });
      if (result === 'forbidden') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      return NextResponse.json({ ok: true });
    });
  });
}

// DELETE — take a note off an account (#4162): its author, an admin or the
// sales dispatcher (mayDeleteAccountNote).
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await accountNotesGate(session);
    if (!g.ok) return g.response;
    const { id, noteId } = await params;
    return withTenantScope(session, async () => {
      const found = await accountNoteFacts(session, id);
      if (!found || !mayReadAccountNotes(found.facts)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const result = await deleteAccountNote(id, noteId, found.facts, g.userId);
      if (result === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404 });
      if (result === 'forbidden') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      await logActivity({
        action: 'account_note.delete',
        actorId: g.userId,
        actorEmail: session.user.email ?? null,
        targetType: 'company',
        targetId: id,
        request,
      });
      return NextResponse.json({ ok: true });
    });
  });
}
