import { dayText } from '@/lib/dateInput';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { addLeadNote } from '@/lib/leadNotes';

// POST { text, notifyUserId?, followUp? } — a free note on a sales record (#3978,
// src/lib/leadNoteRule.ts). Whoever may work the record, or owned it before and
// handed it on; anyone else gets the same 404 as an id that does not exist. A
// colleague's note rings the owner (in-app and e-mail), and the author may send
// it to one colleague who can open the lead (#3996, noteRecipients; anyone else
// is 400 invalid_recipient). Never a contact, never a write to the record.
// `followUp` (#4051): the follow-up the note is about, when the follow-up form sends it.
const schema = z.object({
  text: z.string().max(2000),
  notifyUserId: z.string().min(1).max(64).nullable().optional(),
  followUp: z
    .object({ date: dayText, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional() })
    .nullable()
    .optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await salesPoolGate(session);
    if (!g.ok) return g.response;
    const { id } = await params;
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', code: 'invalid_body' }, { status: 400 });
    return withTenantScope(session, async () => {
      const outcome = await addLeadNote({ session, orgId: g.orgId, relationId: id, text: parsed.data.text, notifyUserId: parsed.data.notifyUserId, followUp: parsed.data.followUp ?? null });
      if (!outcome.ok) {
        return NextResponse.json({ error: outcome.code === 'missing' ? 'Not found' : outcome.code === 'invalid_recipient' ? 'Invalid recipient' : 'Invalid note', code: outcome.code }, { status: outcome.status });
      }
      return NextResponse.json({ ok: true, notified: outcome.notified }, { status: 201 });
    });
  });
}
