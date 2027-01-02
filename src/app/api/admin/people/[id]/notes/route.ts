import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { logAdminChange } from '@/lib/activity';
import { prisma } from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { LIST_LIMIT_MAX } from '@/lib/listLimit';
import { withTenantScope } from '@/lib/orgContext';
import { notedPerson } from '@/lib/personNotes';
import { reportRelationScope } from '@/lib/programScopeRule';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { TEXT_LIMITS } from '@/lib/textLimits';

const bodySchema = z.object({ body: z.string().trim().min(1).max(TEXT_LIMITS.personNote) });

// GET — what the team wrote about a person, newest first: the administration's
// own notes, and the ones a mentor of theirs reads too (RelationNote, of every
// pair this admin may see). `shared` tells the two apart; a shared note is
// written and changed through /api/relation-notes.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('user.read', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;
  const { id } = await params;
  return withTenantScope(session, async () => {
    const person = await notedPerson(session, id, grants);
    if (!person) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const select = { id: true, body: true, createdAt: true, authorId: true, author: { select: { fullName: true } } } as const;
    const pairs = reportRelationScope(grants) as Prisma.MentorshipRelationWhereInput | undefined;
    const [own, shared] = await Promise.all([
      prisma.personNote.findMany({ where: withinTenant({ userId: person.id }, await tenantWhere(session)), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: LIST_LIMIT_MAX, select }),
      (await shellCapabilities(session.user.orgId)).includes('mentorship')
        ? prisma.relationNote.findMany({
            // A scrubbed note keeps its row without words; there is nothing to read in it.
            where: { body: { not: '' }, relation: { AND: [{ menteeId: person.id }, pairs ?? {}] } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: LIST_LIMIT_MAX,
            select,
          })
        : [],
    ]);
    const view = (shared: boolean) => ({ authorId, author, ...note }: (typeof own)[number]) => ({
      ...note,
      shared,
      author: author?.fullName ?? null,
      mine: authorId === session.user.id,
    });
    const notes = [...own.map(view(false)), ...shared.map(view(true))].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return NextResponse.json({ notes });
  });
}

// POST { body } — a note only the administration reads.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requirePermission('relation.write', { request, listing: true });
  if ('error' in gate) return gate.error;
  const { session, grants } = gate;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid note' }, { status: 400 });
  return withTenantScope(session, async () => {
    const person = await notedPerson(session, id, grants);
    if (!person) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const note = await prisma.personNote.create({
      data: { orgId: person.orgId, userId: person.id, authorId: session.user.id, body: parsed.data.body },
      select: { id: true },
    });
    await logAdminChange(session, request, 'person_note.create', { type: 'User', id: person.id });
    return NextResponse.json({ id: note.id }, { status: 201 });
  });
}
