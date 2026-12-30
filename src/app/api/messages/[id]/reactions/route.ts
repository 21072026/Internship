import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { canAccessMessage } from '@/lib/conversations';
import { toggleMessageReaction } from '@/lib/messageReactions';

// Fixed reaction set — keeps input bounded (no arbitrary strings stored).
const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '🎉'] as const;

const schema = z.object({ emoji: z.enum(REACTION_EMOJIS) });

// POST — toggle or replace the current user's reaction on a message.
// Thread participants (and admins) only.
// - Clicking the same emoji the user already has → removes it (toggle off).
// - Clicking a different emoji → atomically replaces the previous reaction (change).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const message = await prisma.message.findUnique({
    where: { id },
    select: { relationId: true, conversationId: true, deletedForEveryoneAt: true },
  });
  if (!message) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const allowed = await canAccessMessage(session.user, message, { write: true });
  if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (message.deletedForEveryoneAt) return NextResponse.json({ error: 'Message deleted' }, { status: 409 });

  const active = await toggleMessageReaction(id, session.user.id, parsed.data.emoji);
  return NextResponse.json({ ok: true, active });
}
