import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { accountNoteFacts, deleteAccountNote } from '@/lib/accountNotes';
import { mayReadAccountNotes } from '@/lib/accountNoteRule';
import { logActivity } from '@/lib/activity';

// DELETE — take a note off an account (#4162): its author, an admin or the
// sales dispatcher (mayDeleteAccountNote).
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await salesPoolGate(session);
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
