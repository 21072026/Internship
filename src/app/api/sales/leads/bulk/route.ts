import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { withRequestScope } from '@/lib/requestContext';
import { withTenantScope } from '@/lib/orgContext';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { handOffLeads, planFollowUps } from '@/lib/salesLeadBulk';
import { HANDOFF_ACTIONS, HANDOFF_NOTE_MAX } from '@/lib/leadHandoffRule';
import { parseNextActionDate, parseNextActionNote, parseNextActionTime } from '@/lib/nextActionRule';
import { LEAD_PAGE_SIZE } from '@/lib/salesLeadListRule';

// The lead list's selection bar (#4273): one follow-up day, or one new owner,
// for the leads ticked on a page. Per lead the same rules as the lead page
// (src/lib/salesLeadBulk.ts); the answer is always `{ done, skipped }`, never
// a success that hides the leads it left out.
const ids = z.array(z.string().min(1).max(64)).min(1).max(LEAD_PAGE_SIZE);
const day = z.string().max(10).nullable().optional();
const time = z.string().max(12).nullable().optional();
const schema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('followUp'), ids, dueOn: day, dueAt: time, note: z.string().max(HANDOFF_NOTE_MAX).nullable().optional() }),
  z.object({
    op: z.literal('handOff'),
    ids,
    toUserId: z.string().min(1).max(64),
    action: z.enum(HANDOFF_ACTIONS),
    note: z.string().max(HANDOFF_NOTE_MAX).nullable().optional(),
    dueOn: day,
    dueAt: time,
    keepFollowUp: z.boolean().optional(),
  }),
]);

const refuse = (code: string) => NextResponse.json({ error: 'Invalid request', code }, { status: 400 });

export async function POST(request: Request) {
  return withRequestScope(request, async () => {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const g = await salesPoolGate(session);
    if (!g.ok) return g.response;
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return refuse('invalid_body');
    const body = parsed.data;
    const unique = [...new Set(body.ids)];
    return withTenantScope(session, async () => {
      if (body.op === 'handOff') {
        const { op: _op, ids: _ids, ...step } = body;
        return NextResponse.json(await handOffLeads({ session, orgId: g.orgId, ids: unique, ...step, request }));
      }
      const at = parseNextActionDate(body.dueOn);
      if (!at.ok || !at.value) return refuse('invalid_date');
      const clock = parseNextActionTime(body.dueAt);
      if (!clock.ok) return refuse(clock.error);
      const note = parseNextActionNote(body.note);
      if (!note.ok) return refuse(note.error);
      return NextResponse.json(await planFollowUps({ session, orgId: g.orgId, ids: unique, at: at.value, time: clock.value, note: note.value }));
    });
  });
}
