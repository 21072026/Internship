import { NextResponse } from 'next/server';
import { z } from 'zod';
import { logAdminChange } from '@/lib/activity';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { notedPerson } from '@/lib/personNotes';
import { TEXT_LIMITS } from '@/lib/textLimits';

const bodySchema = z.object({ body: z.string().trim().min(1).max(TEXT_LIMITS.personNote) });
type Params = { params: Promise<{ id: string; noteId: string }> };

// PATCH { body } — the author's own words, so nobody else changes them.
export async function PATCH(request: Request, { params }: Params) {
  const gate = await requirePermission('relation.write', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;
  const { id, noteId } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid note' }, { status: 400 });
  return withTenantScope(session, async () => {
    const person = await notedPerson(session, id, grants);
    const { count } = person
      ? await prisma.personNote.updateMany({ where: { id: noteId, userId: person.id, authorId: session.user.id }, data: { body: parsed.data.body } })
      : { count: 0 };
    return count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
  });
}

// DELETE — by its author, or by an admin of the whole organization (recorded, without the words).
export async function DELETE(request: Request, { params }: Params) {
  const gate = await requirePermission('relation.write', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;
  const { id, noteId } = await params;
  return withTenantScope(session, async () => {
    const person = await notedPerson(session, id, grants);
    const { count } = person
      ? await prisma.personNote.deleteMany({ where: { id: noteId, userId: person.id, ...(grants ? { authorId: session.user.id } : {}) } })
      : { count: 0 };
    if (!person || !count) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await logAdminChange(session, request, 'person_note.delete', { type: 'User', id: person.id });
    return NextResponse.json({ ok: true });
  });
}
