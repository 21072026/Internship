import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { resolveOrgId } from '@/lib/orgScope';
import { emailDictionary } from '@/i18n/emailDictionary';
import { codeDefault } from '@/lib/notifications/templates';
import { eventDef } from '@/lib/notifications/catalog';
import { getLocale } from '@/i18n/server';
import { CHAT_LEDGER_MAX, listChatDeliveries } from '@/lib/chat/workspaces';

// GET ?workspaceId=…&limit=50 — the chat delivery ledger (#1960): the newest
// attempts of one workspace of the caller's org, so "I never got the message"
// is answered without server access. Event key, recipient name, outcome and
// reason only — never the card body, never a token. ADMIN only, on the route;
// a workspace of another org is 404.
export async function GET(request: Request) {
  const gate = await requirePermission('org.integrations.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const orgId = resolveOrgId(session);
  if (!orgId) return NextResponse.json({ error: 'No organization' }, { status: 403 });
  const sp = new URL(request.url).searchParams;
  const workspaceId = sp.get('workspaceId')?.trim();
  if (!workspaceId) return NextResponse.json({ error: 'workspaceId required' }, { status: 400 });
  const items = await listChatDeliveries(orgId, workspaceId, Number(sp.get('limit')) || CHAT_LEDGER_MAX);
  if (!items) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // What it was about, in the admin's words: the event's own line with the names left open.
  const dict = await emailDictionary(await getLocale(), orgId);
  return NextResponse.json({
    items: items.map((d) => {
      const def = eventDef(d.eventKey);
      const open = Object.fromEntries((def?.params ?? []).map((p) => [p, '…']));
      return { ...d, event: def ? codeDefault(d.eventKey, dict, open).subject : d.eventKey };
    }),
  });
}
